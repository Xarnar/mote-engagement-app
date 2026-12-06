"""Layer 4 — Executive narrative generation (Gemini LLM + deterministic template)
and strict automatic numeric verifier.
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Literal

import httpx

from app.config import Settings

logger = logging.getLogger(__name__)

FLOAT_EPS = 1e-9

SEGMENT_TYPE_LABELS: dict[str, str] = {
    "exposicion": "exposición",
    "actividad": "actividad",
    "discusion": "discusión",
    "evaluacion": "evaluación",
}

MODALITY_LABELS: dict[str, str] = {
    "online": "en línea",
    "hybrid": "híbrida",
}

SYSTEM_PROMPT = (
    "Eres un asistente académico técnico que redacta en español el resumen "
    "ejecutivo post-sesión de MoTE-2 para un docente universitario.\n"
    "REGLAS ESTRICTAS:\n"
    "1. Usa EXCLUSIVAMENTE los datos numéricos, estados de clasificación y "
    "sugerencias exactas presentes en el JSON proporcionado.\n"
    "2. NO inventes, calcules, interpoles ni agregues ningún número, porcentaje, "
    "conteo, duración ni probabilidad que no aparezca en el JSON.\n"
    "3. Escribe todas las cifras en dígitos (ej. 25 %, 0.48, 12 de 40). "
    "No uses listas numeradas; emplea párrafos breves o viñetas con guion (-).\n"
    "4. Incluye explícitamente el signo % en todos los porcentajes y mantén los "
    "títulos exactos de cada segmento entre comillas.\n"
    "5. Si una modalidad (aula o distancia) tiene hiddenForAnonymity=true, indica "
    "únicamente que se omitió para proteger el anonimato (< 5 respuestas) sin "
    "mencionar cifras de esa modalidad.\n"
    "6. No inventes sugerencias adicionales: cita únicamente las del campo "
    "'suggestions' de cada segmento.\n"
    "7. Tono claro, conciso, orientado a un docente sin formación estadística "
    "avanzada, recordando que las clasificaciones orientan y no imponen decisiones."
)


@dataclass(frozen=True)
class ExtractedNumber:
    """A numeric token extracted from generated narrative text."""

    raw: str
    value: float
    kind: Literal["percentage", "scalar"]


@dataclass(frozen=True)
class AllowedNumericPools:
    """Whitelisted numeric values computed by Layers 1-3 for strict verification."""

    percentages: frozenset[float]
    exact_counts: frozenset[int]
    probabilities: frozenset[float]
    durations: frozenset[float]
    segment_titles: tuple[str, ...]


@dataclass(frozen=True)
class VerificationResult:
    """Outcome of strict numeric verification on a narrative draft."""

    passed: bool
    extracted: list[ExtractedNumber]
    unverified: list[ExtractedNumber]
    reason: str | None = None


def _fmt_pct(value: float) -> str:
    return f"{value:.1f}%"


def _fmt_prob(value: float) -> str:
    return f"{value:.2f}"


def _fmt_duration(value: float) -> str:
    if abs(value - round(value)) < 1e-6:
        return str(int(round(value)))
    return f"{value:.1f}"


def _compute_session_totals(segments_analysis: list[dict[str, Any]]) -> dict[str, Any]:
    total_responses = 0
    total_incomp = 0
    total_neg_aff = 0
    counts_by_state = {
        "atencion_sugerida": 0,
        "sin_alertas": 0,
        "datos_insuficientes": 0,
    }
    for seg in segments_analysis:
        qr = (seg.get("rawMetrics") or {}).get("quickResponses") or {}
        total_responses += int(qr.get("total") or 0)
        total_incomp += int(qr.get("incomprehensionCount") or 0)
        total_neg_aff += int(qr.get("negativeAffectCount") or 0)
        state = seg.get("classification") or (seg.get("analytics") or {}).get("classification")
        if state in counts_by_state:
            counts_by_state[state] += 1

    incomp_pct = round((total_incomp / total_responses) * 100.0, 2) if total_responses > 0 else 0.0
    neg_aff_pct = round((total_neg_aff / total_responses) * 100.0, 2) if total_responses > 0 else 0.0
    return {
        "totalSegments": len(segments_analysis),
        "totalQuickResponses": total_responses,
        "globalIncomprehensionCount": total_incomp,
        "globalIncomprehensionPct": incomp_pct,
        "globalNegativeAffectCount": total_neg_aff,
        "globalNegativeAffectPct": neg_aff_pct,
        "segmentsByClassification": counts_by_state,
    }


def build_llm_anonymous_payload(
    *,
    session_number: int,
    course_modality: str | None,
    connected_count: int,
    closed_sessions_count: int,
    prior_source: str,
    segments_analysis: list[dict[str, Any]],
    settings: Settings,
) -> dict[str, Any]:
    """Construct a strictly anonymous JSON payload for Layer 4 LLM drafting.

    Zero user/room/course IDs, zero course codes, zero free-text objectives or
    student comments, and zero counts/percentages for modalities hidden by anonymity.
    """
    totals = _compute_session_totals(segments_analysis)
    is_first_session = closed_sessions_count <= 0 or prior_source.startswith("uniform")

    anon_segments: list[dict[str, Any]] = []
    for seg in segments_analysis:
        raw = seg.get("rawMetrics") or {}
        qr = raw.get("quickResponses") or {}
        analytics = seg.get("analytics") or {}
        comp = analytics.get("comprehension") or {}
        aff = analytics.get("affective") or {}
        comp_ci = comp.get("credibleInterval95") or {}
        aff_ci = aff.get("credibleInterval95") or {}
        comp_w = comp.get("wilsonInterval95") or {}
        aff_w = aff.get("wilsonInterval95") or {}
        mod_bd = analytics.get("modalityBreakdown") or {}

        modality_comparison: dict[str, Any] = {}
        for mod in ("aula", "distancia"):
            entry = mod_bd.get(mod)
            if not entry:
                continue
            if entry.get("hiddenForAnonymity", True):
                modality_comparison[mod] = {
                    "hiddenForAnonymity": True,
                    "note": f"Oculto por anonimato (menos de {settings.anonymity_min_n} respuestas)",
                }
            else:
                modality_comparison[mod] = {
                    "hiddenForAnonymity": False,
                    "respondedCount": int(entry.get("quickResponsesCount") or 0),
                    "incomprehensionPct": entry.get("incomprehensionPct"),
                    "negativeAffectPct": entry.get("negativeAffectPct"),
                }

        suggestions_texts = [
            s["text"] for s in (seg.get("suggestions") or []) if isinstance(s, dict) and s.get("text")
        ]

        seg_connected = int(raw.get("connectedCount") or connected_count or 0)
        seg_n = int(qr.get("total") or 0)
        response_rate_pct = round(float(qr.get("responseRate") or 0.0) * 100.0, 2)

        seg_entry: dict[str, Any] = {
            "segmentNumber": int(seg.get("segmentIndex", 0)) + 1,
            "title": str(seg.get("title") or "Segmento"),
            "type": str(seg.get("type") or "exposicion"),
            "plannedDurationMin": seg.get("plannedDurationMin"),
            "actualDurationMin": seg.get("actualDurationMin"),
            "durationDeltaMin": analytics.get("durationDeltaMin"),
            "anticipatedDifficulty": bool(seg.get("anticipatedDifficulty", False)),
            "connectedCount": seg_connected,
            "respondedCount": seg_n,
            "responseRatePct": response_rate_pct,
            "classification": analytics.get("classification", seg.get("classification")),
            "classificationLabel": analytics.get("classificationLabel", ""),
            "alertDimensions": analytics.get("alertDimensions", []),
            "comprehension": {
                "rawCount": int(comp.get("observedSuccesses") or 0),
                "rawPct": comp.get("rawPct"),
                "posteriorMeanPct": comp.get("posteriorMeanPct"),
                "ci95LowPct": comp_ci.get("lowerPct"),
                "ci95HighPct": comp_ci.get("upperPct"),
                "probAboveThreshold": comp.get("probAboveThreshold"),
                "probAboveThresholdPct": comp.get("probAboveThresholdPct"),
                "wilson95LowPct": comp_w.get("lowerPct"),
                "wilson95HighPct": comp_w.get("upperPct"),
            },
            "affective": {
                "rawCount": int(aff.get("observedSuccesses") or 0),
                "rawPct": aff.get("rawPct"),
                "posteriorMeanPct": aff.get("posteriorMeanPct"),
                "ci95LowPct": aff_ci.get("lowerPct"),
                "ci95HighPct": aff_ci.get("upperPct"),
                "probAboveThreshold": aff.get("probAboveThreshold"),
                "probAboveThresholdPct": aff.get("probAboveThresholdPct"),
                "wilson95LowPct": aff_w.get("lowerPct"),
                "wilson95HighPct": aff_w.get("upperPct"),
            },
            "modalityComparison": modality_comparison,
            "modalityGap": (
                {
                    "incomprehensionDeltaPct": analytics["modalityGap"]["incomprehensionDeltaPct"],
                    "negativeAffectDeltaPct": analytics["modalityGap"]["negativeAffectDeltaPct"],
                }
                if analytics.get("modalityGap")
                else None
            ),
            "suggestions": suggestions_texts,
        }
        anon_segments.append(seg_entry)

    return {
        "sessionNumber": int(session_number),
        "courseModality": course_modality or "no_especificada",
        "connectedCount": int(connected_count),
        "isFirstSessionPrior": is_first_session,
        "closedSessionsCount": int(closed_sessions_count),
        "alertThresholdPct": round(settings.alert_threshold * 100.0, 2),
        "alertProbabilityThreshold": round(settings.alert_probability_threshold, 4),
        "minResponses": int(settings.min_responses),
        "anonymityMinResponses": int(settings.anonymity_min_n),
        "credibleIntervalLevelPct": round(settings.credible_interval_level * 100.0, 2),
        **totals,
        "segments": anon_segments,
    }


def collect_allowed_numeric_pools(
    *,
    session_number: int,
    connected_count: int,
    closed_sessions_count: int,
    prior_source: str,
    segments_analysis: list[dict[str, Any]],
    settings: Settings,
) -> AllowedNumericPools:
    """Gather all mathematically valid numbers computed by Layers 1-3."""
    totals = _compute_session_totals(segments_analysis)

    percentages: set[float] = {
        round(settings.credible_interval_level * 100.0, 4),
        round(settings.alert_threshold * 100.0, 4),
        round(settings.alert_probability_threshold * 100.0, 4),
    }
    exact_counts: set[int] = {
        int(session_number),
        int(connected_count),
        int(closed_sessions_count),
        int(settings.min_responses),
        int(settings.anonymity_min_n),
        int(totals["totalSegments"]),
        int(totals["totalQuickResponses"]),
        int(totals["globalIncomprehensionCount"]),
        int(totals["globalNegativeAffectCount"]),
    }
    for cnt in totals["segmentsByClassification"].values():
        exact_counts.add(int(cnt))

    if closed_sessions_count <= 0 or prior_source.startswith("uniform"):
        exact_counts.add(1)  # Beta(1, 1)

    if totals["totalQuickResponses"] > 0:
        percentages.add(totals["globalIncomprehensionPct"])
        percentages.add(totals["globalNegativeAffectPct"])

    probabilities: set[float] = {
        round(settings.alert_threshold, 4),
        round(settings.alert_probability_threshold, 4),
    }
    durations: set[float] = set()
    titles: list[str] = []

    for seg in segments_analysis:
        title = str(seg.get("title") or "").strip()
        if title:
            titles.append(title)

        seg_idx = int(seg.get("segmentIndex", 0))
        exact_counts.add(seg_idx)
        exact_counts.add(seg_idx + 1)
        if seg.get("order") is not None:
            ord_val = int(seg["order"])
            exact_counts.add(ord_val)
            exact_counts.add(ord_val + 1)

        raw = seg.get("rawMetrics") or {}
        qr = raw.get("quickResponses") or {}
        analytics = seg.get("analytics") or {}

        exact_counts.add(int(raw.get("connectedCount") or connected_count or 0))
        exact_counts.add(int(qr.get("total") or 0))
        exact_counts.add(int(qr.get("incomprehensionCount") or 0))
        exact_counts.add(int(qr.get("negativeAffectCount") or 0))
        percentages.add(round(float(qr.get("responseRate") or 0.0) * 100.0, 4))

        for dur_key in ("plannedDurationMin", "actualDurationMin"):
            dur_val = seg.get(dur_key)
            if dur_val is not None:
                durations.add(float(dur_val))
        delta_val = analytics.get("durationDeltaMin")
        if delta_val is not None:
            durations.add(float(delta_val))
            durations.add(abs(float(delta_val)))

        for dim_key in ("comprehension", "affective"):
            dim = analytics.get(dim_key) or {}
            if not dim:
                continue
            exact_counts.add(int(dim.get("observedSuccesses") or 0))
            exact_counts.add(int(dim.get("observedTrials") or 0))
            for rate_key in ("rawRate", "posteriorMean", "probAboveThreshold"):
                if dim.get(rate_key) is not None:
                    r_val = float(dim[rate_key])
                    probabilities.add(r_val)
                    percentages.add(round(r_val * 100.0, 4))
            for pct_key in ("rawPct", "posteriorMeanPct", "probAboveThresholdPct"):
                if dim.get(pct_key) is not None:
                    percentages.add(float(dim[pct_key]))

            ci = dim.get("credibleInterval95") or {}
            for k_pct in ("lowerPct", "upperPct"):
                if ci.get(k_pct) is not None:
                    percentages.add(float(ci[k_pct]))
            for k_r in ("lower", "upper"):
                if ci.get(k_r) is not None:
                    percentages.add(round(float(ci[k_r]) * 100.0, 4))

            wilson = dim.get("wilsonInterval95") or {}
            for k_pct in ("lowerPct", "upperPct"):
                if wilson.get(k_pct) is not None:
                    percentages.add(float(wilson[k_pct]))
            for k_r in ("lower", "upper"):
                if wilson.get(k_r) is not None:
                    percentages.add(round(float(wilson[k_r]) * 100.0, 4))

        # Only expose modality numbers when NOT hiddenForAnonymity.
        mod_bd = analytics.get("modalityBreakdown") or {}
        for mod in ("aula", "distancia"):
            entry = mod_bd.get(mod)
            if entry and not entry.get("hiddenForAnonymity", True):
                exact_counts.add(int(entry.get("quickResponsesCount") or 0))
                if entry.get("incomprehensionCount") is not None:
                    exact_counts.add(int(entry["incomprehensionCount"]))
                if entry.get("negativeAffectCount") is not None:
                    exact_counts.add(int(entry["negativeAffectCount"]))
                if entry.get("incomprehensionPct") is not None:
                    percentages.add(float(entry["incomprehensionPct"]))
                if entry.get("negativeAffectPct") is not None:
                    percentages.add(float(entry["negativeAffectPct"]))

        mod_gap = analytics.get("modalityGap")
        if mod_gap:
            for g_key in ("incomprehensionDeltaPct", "negativeAffectDeltaPct"):
                if mod_gap.get(g_key) is not None:
                    gv = float(mod_gap[g_key])
                    percentages.add(gv)
                    percentages.add(abs(gv))

    # Longest titles first to avoid partial masking collisions.
    sorted_titles = tuple(sorted(set(titles), key=len, reverse=True))
    return AllowedNumericPools(
        percentages=frozenset(percentages),
        exact_counts=frozenset(exact_counts),
        probabilities=frozenset(probabilities),
        durations=frozenset(durations),
        segment_titles=sorted_titles,
    )


_RANGE_DASH_RE = re.compile(r"(\d\s*%?)\s*[–—-]\s*(\d)")
_TOKEN_RE = re.compile(
    r"(?<![A-Za-zÀ-ÿ0-9])"
    r"(?P<sign>[+-]?)"
    r"(?P<num>\d+(?:[.,]\d+)?)"
    r"(?P<suffix>\s*(?:%|por\s+ciento\b|puntos?\s+porcentuales?\b|p\.?p\.?(?![A-Za-zÀ-ÿ0-9])))?",
    re.IGNORECASE,
)
_RANGE_CONNECTOR_RE = re.compile(r"^\s*(?:a|y|hasta|o)\s*$", re.IGNORECASE)
_BRACKET_CONNECTOR_RE = re.compile(r"^\s*[,;]\s*$")
_CLOSING_PCT_RE = re.compile(
    r"^\s*[\]\)]\s*(?:%|por\s+ciento\b|puntos?\s+porcentuales?\b)",
    re.IGNORECASE,
)
_PLATFORM_NAME_RE = re.compile(r"\bMoTE[\s-]?2\b", re.IGNORECASE)


def extract_numbers_from_text(
    text: str,
    segment_titles: tuple[str, ...] = (),
) -> list[ExtractedNumber]:
    """Extract all numeric values and percentages from Spanish narrative text.

    Masks verbatim segment titles (so numbers inside titles like 'Tema 2' are not
    treated as invented statistics) and the platform name 'MoTE-2'.
    """
    cleaned = text
    for title in segment_titles:
        if title and any(ch.isdigit() for ch in title):
            cleaned = re.sub(re.escape(title), " ", cleaned, flags=re.IGNORECASE)

    cleaned = _PLATFORM_NAME_RE.sub(" MoTE ", cleaned)
    # Convert range hyphens between numbers (e.g. '15-37%', '15%–37%') into ' a '
    # so the upper bound is not misparsed as negative.
    cleaned = _RANGE_DASH_RE.sub(r"\1 a \2", cleaned)

    matches = list(_TOKEN_RE.finditer(cleaned))
    kinds: list[Literal["percentage", "scalar"]] = []
    values: list[float] = []
    raws: list[str] = []

    for m in matches:
        sign = m.group("sign") or ""
        # Only preserve leading '+'/'-' when not directly glued to a previous word/bracket-end
        if sign and m.start() > 0 and cleaned[m.start() - 1] not in " \t\n\r([:=,;":
            sign = ""
        num_str = m.group("num").replace(",", ".")
        val = float(f"{sign}{num_str}")
        suffix = m.group("suffix")
        kind: Literal["percentage", "scalar"] = "percentage" if suffix else "scalar"
        kinds.append(kind)
        values.append(val)
        raws.append(m.group(0).strip())

    # Propagate percentage kind across Spanish ranges like 'entre 15 y 37 %' or '[15, 37]%'
    for idx in range(len(matches) - 1, 0, -1):
        prev_m = matches[idx - 1]
        curr_m = matches[idx]
        between = cleaned[prev_m.end() : curr_m.start()]
        if kinds[idx] == "percentage" and _RANGE_CONNECTOR_RE.match(between):
            kinds[idx - 1] = "percentage"
        elif _BRACKET_CONNECTOR_RE.match(between):
            after_curr = cleaned[curr_m.end() :]
            if kinds[idx] == "percentage" or _CLOSING_PCT_RE.match(after_curr):
                kinds[idx] = "percentage"
                kinds[idx - 1] = "percentage"

    return [
        ExtractedNumber(raw=r, value=v, kind=k)
        for r, v, k in zip(raws, values, kinds)
    ]


def _is_token_allowed(
    token: ExtractedNumber,
    pools: AllowedNumericPools,
    tolerance_pct: float,
) -> bool:
    val = token.value
    if token.kind == "percentage":
        return any(
            abs(val - allowed) <= tolerance_pct + FLOAT_EPS
            for allowed in pools.percentages
        )

    # Scalar token: check exact integer counts, durations, or [0, 1] probabilities.
    if abs(val - round(val)) <= FLOAT_EPS and int(round(val)) in pools.exact_counts:
        return True

    # Probabilities in [0, 1] scale share the same ±0.5 pp tolerance (= ±0.005).
    prob_tol = tolerance_pct / 100.0
    if 0.0 <= val <= 1.0 and any(
        abs(val - allowed_p) <= prob_tol + FLOAT_EPS
        for allowed_p in pools.probabilities
    ):
        return True

    # Durations in minutes: exact match or ±0.05 min (or integer rounding of fractional duration).
    for dur in pools.durations:
        if abs(val - dur) <= 0.05 + FLOAT_EPS:
            return True
        if abs(dur - round(dur)) > FLOAT_EPS and abs(val - round(dur)) <= FLOAT_EPS:
            return True

    return False


def verify_narrative_numbers(
    text: str,
    pools: AllowedNumericPools,
    *,
    tolerance_pct: float = 0.5,
) -> VerificationResult:
    """Verify every number/percentage in text against computed Layers 1-3 pools."""
    if not text or len(text.strip()) < 20:
        return VerificationResult(
            passed=False,
            extracted=[],
            unverified=[],
            reason="Texto narrativo vacío o demasiado corto.",
        )

    extracted = extract_numbers_from_text(text, segment_titles=pools.segment_titles)
    unverified = [
        tok for tok in extracted if not _is_token_allowed(tok, pools, tolerance_pct)
    ]
    if unverified:
        bad = ", ".join(f"'{t.raw}'" for t in unverified)
        return VerificationResult(
            passed=False,
            extracted=extracted,
            unverified=unverified,
            reason=f"Cifras no verificadas en el texto generado: {bad}.",
        )

    return VerificationResult(passed=True, extracted=extracted, unverified=[])


def build_deterministic_template(
    *,
    session_number: int,
    course_modality: str | None,
    connected_count: int,
    closed_sessions_count: int,
    prior_source: str,
    segments_analysis: list[dict[str, Any]],
    settings: Settings,
) -> str:
    """Render a consistent, teacher-friendly deterministic Spanish summary."""
    totals = _compute_session_totals(segments_analysis)
    mod_label = MODALITY_LABELS.get((course_modality or "").lower())
    mod_fragment = f" (modalidad {mod_label})" if mod_label else ""

    lines: list[str] = [
        (
            f"Sesión #{session_number}{mod_fragment} finalizada con "
            f"{totals['totalSegments']} segmento(s), {connected_count} estudiante(s) "
            f"conectado(s) y {totals['totalQuickResponses']} respuesta(s) rápida(s) "
            "registrada(s)."
        )
    ]

    if totals["totalQuickResponses"] > 0:
        if closed_sessions_count <= 0 or prior_source.startswith("uniform"):
            prior_note = "distribución previa poco informativa Beta(1, 1) (primera sesión sin historial)"
        else:
            prior_note = f"previa empírica del curso basada en {closed_sessions_count} sesión(es) previa(s)"
        lines.append(
            f"Resumen global: incomprensión observada de "
            f"{_fmt_pct(totals['globalIncomprehensionPct'])} "
            f"({totals['globalIncomprehensionCount']}/{totals['totalQuickResponses']}); "
            f"afecto negativo observado de {_fmt_pct(totals['globalNegativeAffectPct'])} "
            f"({totals['globalNegativeAffectCount']}/{totals['totalQuickResponses']}). "
            f"Estimación bayesiana calculada con {prior_note}."
        )
    else:
        lines.append(
            "No se registraron respuestas rápidas durante la sesión; todos los "
            "segmentos se reportan sin evidencia suficiente de consulta rápida."
        )

    counts = totals["segmentsByClassification"]
    lines.append(
        f"Distribución de estados: {counts['atencion_sugerida']} con atención sugerida, "
        f"{counts['sin_alertas']} sin alertas y {counts['datos_insuficientes']} con "
        "datos insuficientes."
    )

    threshold_pct = settings.alert_threshold * 100.0
    for seg in segments_analysis:
        seg_num = int(seg.get("segmentIndex", 0)) + 1
        title = str(seg.get("title") or "Segmento")
        seg_type = SEGMENT_TYPE_LABELS.get(
            str(seg.get("type") or "").lower(), str(seg.get("type") or "exposición")
        )
        raw = seg.get("rawMetrics") or {}
        qr = raw.get("quickResponses") or {}
        analytics = seg.get("analytics") or {}
        state = analytics.get("classification", seg.get("classification"))
        state_label = analytics.get("classificationLabel", state)
        seg_n = int(qr.get("total") or 0)
        seg_conn = int(raw.get("connectedCount") or connected_count or 0)
        resp_rate_pct = float(qr.get("responseRate") or 0.0) * 100.0
        anticipated = "sí" if seg.get("anticipatedDifficulty") else "no"

        parts = [f'- Segmento {seg_num} ("{title}", {seg_type}).']

        planned = seg.get("plannedDurationMin")
        actual = seg.get("actualDurationMin")
        if planned is not None and planned > 0 and actual is not None:
            parts.append(
                f"Duración prevista {_fmt_duration(planned)} min, "
                f"real {_fmt_duration(actual)} min."
            )
        elif planned is not None and planned > 0:
            parts.append(f"Duración prevista {_fmt_duration(planned)} min.")

        if seg_conn > 0:
            parts.append(
                f"Respondieron {seg_n} de {seg_conn} estudiantes "
                f"({_fmt_pct(resp_rate_pct)})."
            )
        else:
            parts.append(f"Se registraron {seg_n} respuesta(s) rápida(s).")

        if state == "datos_insuficientes":
            parts.append(
                f"Estado: {state_label} (menos de {settings.min_responses} respuestas). "
                f"Dificultad anticipada: {anticipated}."
            )
        else:
            comp = analytics.get("comprehension") or {}
            aff = analytics.get("affective") or {}
            comp_ci = comp.get("credibleInterval95") or {}
            aff_ci = aff.get("credibleInterval95") or {}

            parts.append(
                f"Incomprensión observada: {comp.get('observedSuccesses', 0)}/{seg_n} "
                f"({_fmt_pct(float(comp.get('rawPct', 0.0)))}); estimación bayesiana "
                f"{_fmt_pct(float(comp.get('posteriorMeanPct', 0.0)))} "
                f"(IC 95%: {_fmt_pct(float(comp_ci.get('lowerPct', 0.0)))} a "
                f"{_fmt_pct(float(comp_ci.get('upperPct', 0.0)))}, "
                f"probabilidad de superar {_fmt_pct(threshold_pct)}: "
                f"{_fmt_prob(float(comp.get('probAboveThreshold', 0.0)))})."
            )
            parts.append(
                f"Afecto negativo observado: {aff.get('observedSuccesses', 0)}/{seg_n} "
                f"({_fmt_pct(float(aff.get('rawPct', 0.0)))}); estimación bayesiana "
                f"{_fmt_pct(float(aff.get('posteriorMeanPct', 0.0)))} "
                f"(IC 95%: {_fmt_pct(float(aff_ci.get('lowerPct', 0.0)))} a "
                f"{_fmt_pct(float(aff_ci.get('upperPct', 0.0)))}, "
                f"probabilidad de superar {_fmt_pct(threshold_pct)}: "
                f"{_fmt_prob(float(aff.get('probAboveThreshold', 0.0)))})."
            )
            parts.append(
                f"Estado: {state_label}. Dificultad anticipada: {anticipated}."
            )

        mod_bd = analytics.get("modalityBreakdown") or {}
        aula = mod_bd.get("aula")
        distancia = mod_bd.get("distancia")
        if aula and distancia:
            aula_hidden = bool(aula.get("hiddenForAnonymity", True))
            dist_hidden = bool(distancia.get("hiddenForAnonymity", True))
            aula_n = int(aula.get("quickResponsesCount") or 0)
            dist_n = int(distancia.get("quickResponsesCount") or 0)
            if not aula_hidden and not dist_hidden:
                parts.append(
                    f"Desglose descriptivo por modalidad: aula "
                    f"({aula_n} respuestas, {_fmt_pct(float(aula['incomprehensionPct']))} "
                    f"incomprensión, {_fmt_pct(float(aula['negativeAffectPct']))} afecto negativo) "
                    f"vs. distancia ({dist_n} respuestas, "
                    f"{_fmt_pct(float(distancia['incomprehensionPct']))} incomprensión, "
                    f"{_fmt_pct(float(distancia['negativeAffectPct']))} afecto negativo)."
                )
            elif (aula_n > 0 and aula_hidden) or (dist_n > 0 and dist_hidden):
                parts.append(
                    "Comparación aula/distancia omitida en modalidades con menos de "
                    f"{settings.anonymity_min_n} respuestas para proteger el anonimato."
                )

        suggestions = seg.get("suggestions") or []
        if suggestions:
            sug_joined = " ".join(s["text"] for s in suggestions if s.get("text"))
            parts.append(f"Sugerencia(s): {sug_joined}")

        lines.append(" ".join(parts))

    lines.append(
        "Nota: estas estimaciones y sugerencias orientan la reflexión docente y "
        "no sustituyen su criterio pedagógico."
    )
    return "\n".join(lines)


async def call_gemini_api(
    anonymous_payload: dict[str, Any],
    settings: Settings,
) -> str:
    """Invoke Gemini generateContent API over HTTPS with anonymous JSON only."""
    url = f"{settings.gemini_base_url}/models/{settings.gemini_model}:generateContent"
    user_prompt = (
        "Redacta un resumen ejecutivo claro y conciso en español para el docente "
        "a partir del siguiente JSON con agregados numéricos anónimos de la sesión:\n"
        f"```json\n{json.dumps(anonymous_payload, ensure_ascii=False)}\n```"
    )
    generation_config: dict[str, Any] = {
        "temperature": settings.llm_temperature,
        "maxOutputTokens": settings.llm_max_output_tokens,
    }
    if "2.5-flash" in settings.gemini_model:
        generation_config["thinkingConfig"] = {"thinkingBudget": 0}

    body = {
        "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": generation_config,
    }
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": settings.gemini_api_key,
    }

    async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
        response = await client.post(url, json=body, headers=headers)
        response.raise_for_status()
        data = response.json()

    candidates = data.get("candidates") or []
    if not candidates:
        raise ValueError("Gemini API returned no candidates")
    parts = ((candidates[0].get("content") or {}).get("parts")) or []
    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
    if not text:
        raise ValueError("Gemini API returned empty text")
    return text


LLMCaller = Callable[[dict[str, Any], Settings], Awaitable[str]]


@dataclass(frozen=True)
class NarrativeResult:
    narrative_text: str
    narrative_source: Literal["llm", "template"]
    passed_verification: bool
    llm_attempted: bool
    llm_verification_passed: bool | None
    fallback_reason: str | None = None


async def generate_verified_narrative(
    *,
    session_number: int,
    course_modality: str | None,
    connected_count: int,
    closed_sessions_count: int,
    prior_source: str,
    segments_analysis: list[dict[str, Any]],
    settings: Settings,
    llm_caller: LLMCaller | None = None,
) -> NarrativeResult:
    """Generate narrative via Gemini LLM when configured, verifying all numbers.

    Always falls back to the deterministic template (narrativeSource='template',
    passedVerification=True) if the LLM is disabled, fails, times out, or emits
    any unverified numeric value beyond tolerance (±0.5 pp).
    """
    pools = collect_allowed_numeric_pools(
        session_number=session_number,
        connected_count=connected_count,
        closed_sessions_count=closed_sessions_count,
        prior_source=prior_source,
        segments_analysis=segments_analysis,
        settings=settings,
    )
    fallback_text = build_deterministic_template(
        session_number=session_number,
        course_modality=course_modality,
        connected_count=connected_count,
        closed_sessions_count=closed_sessions_count,
        prior_source=prior_source,
        segments_analysis=segments_analysis,
        settings=settings,
    )

    provider = settings.llm_provider.strip().lower()
    if provider != "gemini" or (not settings.has_valid_gemini_key and llm_caller is None):
        return NarrativeResult(
            narrative_text=fallback_text,
            narrative_source="template",
            passed_verification=True,
            llm_attempted=False,
            llm_verification_passed=None,
            fallback_reason=(
                "llm_provider_template" if provider == "template" else "llm_not_configured"
            ),
        )

    caller = llm_caller or call_gemini_api
    anonymous_payload = build_llm_anonymous_payload(
        session_number=session_number,
        course_modality=course_modality,
        connected_count=connected_count,
        closed_sessions_count=closed_sessions_count,
        prior_source=prior_source,
        segments_analysis=segments_analysis,
        settings=settings,
    )

    try:
        draft = await caller(anonymous_payload, settings)
    except Exception as exc:  # noqa: BLE001 — intentional safe fallback to template
        logger.warning("LLM generation failed (%s); falling back to template.", exc)
        return NarrativeResult(
            narrative_text=fallback_text,
            narrative_source="template",
            passed_verification=True,
            llm_attempted=True,
            llm_verification_passed=False,
            fallback_reason=f"llm_error: {type(exc).__name__}",
        )

    verification = verify_narrative_numbers(
        draft,
        pools,
        tolerance_pct=settings.numeric_tolerance_pct,
    )
    if verification.passed:
        return NarrativeResult(
            narrative_text=draft.strip(),
            narrative_source="llm",
            passed_verification=True,
            llm_attempted=True,
            llm_verification_passed=True,
        )

    logger.warning(
        "LLM draft rejected by numeric verifier (%s); falling back to template.",
        verification.reason,
    )
    return NarrativeResult(
        narrative_text=fallback_text,
        narrative_source="template",
        passed_verification=True,
        llm_attempted=True,
        llm_verification_passed=False,
        fallback_reason=verification.reason,
    )
