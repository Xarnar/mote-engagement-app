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
    "ESTRUCTURA OBLIGATORIA (texto plano, SIN markdown **, *, # ni listas numeradas, "
    "separando los 3 bloques con una línea en blanco):\n"
    "1) Panorama general (1 párrafo breve sin viñetas ni encabezado): resume el número "
    "de sesión, modalidad, total de segmentos, estudiantes conectados, total de respuestas "
    "rápidas, incomprensión y afecto negativo globales observados (si hubo respuestas), "
    "tipo de previa bayesiana (menciona Beta(1, 1) SOLO si isFirstSessionPrior es true; "
    "si es false menciona closedSessionsCount sesiones previas y NO escribas Beta(1, 1)) "
    "y la distribución de estados (atención sugerida, sin alertas, datos insuficientes).\n"
    "2) Detalle por segmento (tras una línea en blanco): escribe EXACTAMENTE una línea "
    "por cada segmento en orden, comenzando siempre con:\n"
    '- Segmento N ("Título exacto", tipo): ...\n'
    "Incluye duración prevista y real (si actualDurationMin no es null), participación "
    "(respondedCount de connectedCount y responseRatePct%), estado (classificationLabel), "
    "dificultad anticipada (sí/no), métricas de incomprensión y afecto negativo cuando "
    "classification != 'datos_insuficientes' (conteo rawCount/respondedCount, rawPct%, "
    "estimación bayesiana posteriorMeanPct%, IC 95%: ci95LowPct% a ci95HighPct% y "
    "probabilidad probAboveThreshold de superar alertThresholdPct%), comparación "
    "aula/distancia (o aviso de omisión por anonimato si hiddenForAnonymity=true) y "
    "las sugerencias exactas del campo 'suggestions'.\n"
    "3) Nota aclaratoria al pie (tras una línea en blanco): una única línea que comience "
    "exactamente con 'Nota: ' recordando que las estimaciones y sugerencias orientan la "
    "reflexión docente y no sustituyen su criterio pedagógico.\n"
    "REGLAS NUMÉRICAS ESTRICTAS (el texto pasa por un verificador automático):\n"
    "- COPIA LITERALMENTE las cifras del JSON (ya vienen redondeadas; NO redondees, "
    "NO trunques, NO inventes, NO sumes, NO restes ni calcules complementos como "
    "cuántos SÍ entendieron, cuántos NO respondieron o porcentajes 100% - X%).\n"
    "- Escribe todas las cifras en dígitos con punto decimal y porcentajes entre "
    "paréntesis junto a cada fracción (ej. 25.0%, 0.48, 12/20 (60.0%)). "
    "NO uses ordinales (1.er, 2.º) ni listas numeradas.\n"
    "- Coloca el signo % pegado a TODOS los porcentajes, incluyendo ambos extremos de "
    "cada intervalo (ej. IC 95%: 8.0% a 35.8%) y el umbral (25.0%).\n"
    "- Usa las etiquetas en español ('courseModalityLabel' para la modalidad y "
    "'typeLabel' para el tipo de segmento) y mantén los títulos exactos entre comillas dobles.\n"
    "- Si aula o distancia tiene hiddenForAnonymity=true, indica únicamente que se "
    "omitió para proteger el anonimato (menos de 5 respuestas) sin mencionar ninguna "
    "cifra de esa modalidad.\n"
    "- Cita únicamente las sugerencias textuales del campo 'suggestions'. Si la lista "
    "'suggestions' está vacía, omite la mención o escribe 'sin sugerencias específicas' "
    "(NUNCA escribas corchetes '[]')."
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


def _round_opt(value: Any, ndigits: int) -> float | None:
    if value is None:
        return None
    return round(float(value), ndigits)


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
                    "incomprehensionPct": _round_opt(entry.get("incomprehensionPct"), 1),
                    "negativeAffectPct": _round_opt(entry.get("negativeAffectPct"), 1),
                }

        suggestions_texts = [
            s["text"] for s in (seg.get("suggestions") or []) if isinstance(s, dict) and s.get("text")
        ]

        seg_connected = int(raw.get("connectedCount") or connected_count or 0)
        seg_n = int(qr.get("total") or 0)
        response_rate_pct = round(float(qr.get("responseRate") or 0.0) * 100.0, 1)
        seg_type_raw = str(seg.get("type") or "exposicion")
        seg_type_label = SEGMENT_TYPE_LABELS.get(seg_type_raw.lower(), seg_type_raw)

        seg_entry: dict[str, Any] = {
            "segmentNumber": int(seg.get("segmentIndex", 0)) + 1,
            "title": str(seg.get("title") or "Segmento"),
            "type": seg_type_raw,
            "typeLabel": seg_type_label,
            "plannedDurationMin": _round_opt(seg.get("plannedDurationMin"), 1),
            "actualDurationMin": _round_opt(seg.get("actualDurationMin"), 2),
            "durationDeltaMin": _round_opt(analytics.get("durationDeltaMin"), 1),
            "anticipatedDifficulty": bool(seg.get("anticipatedDifficulty", False)),
            "connectedCount": seg_connected,
            "respondedCount": seg_n,
            "responseRatePct": response_rate_pct,
            "classification": analytics.get("classification", seg.get("classification")),
            "classificationLabel": analytics.get("classificationLabel", ""),
            "alertDimensions": analytics.get("alertDimensions", []),
            "comprehension": {
                "rawCount": int(comp.get("observedSuccesses") or 0),
                "rawPct": _round_opt(comp.get("rawPct"), 1),
                "posteriorMeanPct": _round_opt(comp.get("posteriorMeanPct"), 1),
                "ci95LowPct": _round_opt(comp_ci.get("lowerPct"), 1),
                "ci95HighPct": _round_opt(comp_ci.get("upperPct"), 1),
                "probAboveThreshold": _round_opt(comp.get("probAboveThreshold"), 2),
                "probAboveThresholdPct": _round_opt(comp.get("probAboveThresholdPct"), 1),
                "wilson95LowPct": _round_opt(comp_w.get("lowerPct"), 1),
                "wilson95HighPct": _round_opt(comp_w.get("upperPct"), 1),
            },
            "affective": {
                "rawCount": int(aff.get("observedSuccesses") or 0),
                "rawPct": _round_opt(aff.get("rawPct"), 1),
                "posteriorMeanPct": _round_opt(aff.get("posteriorMeanPct"), 1),
                "ci95LowPct": _round_opt(aff_ci.get("lowerPct"), 1),
                "ci95HighPct": _round_opt(aff_ci.get("upperPct"), 1),
                "probAboveThreshold": _round_opt(aff.get("probAboveThreshold"), 2),
                "probAboveThresholdPct": _round_opt(aff.get("probAboveThresholdPct"), 1),
                "wilson95LowPct": _round_opt(aff_w.get("lowerPct"), 1),
                "wilson95HighPct": _round_opt(aff_w.get("upperPct"), 1),
            },
            "modalityComparison": modality_comparison,
            "modalityGap": (
                {
                    "incomprehensionDeltaPct": _round_opt(
                        analytics["modalityGap"]["incomprehensionDeltaPct"], 1
                    ),
                    "negativeAffectDeltaPct": _round_opt(
                        analytics["modalityGap"]["negativeAffectDeltaPct"], 1
                    ),
                }
                if analytics.get("modalityGap")
                else None
            ),
            "suggestions": suggestions_texts,
        }
        anon_segments.append(seg_entry)

    rounded_totals = {
        **totals,
        "globalIncomprehensionPct": round(float(totals["globalIncomprehensionPct"]), 1),
        "globalNegativeAffectPct": round(float(totals["globalNegativeAffectPct"]), 1),
    }
    modality_raw = (course_modality or "no_especificada").lower()
    return {
        "sessionNumber": int(session_number),
        "courseModality": course_modality or "no_especificada",
        "courseModalityLabel": MODALITY_LABELS.get(modality_raw, "no especificada"),
        "connectedCount": int(connected_count),
        "isFirstSessionPrior": is_first_session,
        "closedSessionsCount": int(closed_sessions_count),
        "alertThresholdPct": round(settings.alert_threshold * 100.0, 1),
        "alertProbabilityThreshold": round(settings.alert_probability_threshold, 2),
        "minResponses": int(settings.min_responses),
        "anonymityMinResponses": int(settings.anonymity_min_n),
        "credibleIntervalLevelPct": round(settings.credible_interval_level * 100.0, 1),
        **rounded_totals,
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
_RANGE_CONNECTOR_RE = re.compile(r"^\s*(?:a|hasta|o)\s*$", re.IGNORECASE)
_AND_CONNECTOR_RE = re.compile(r"^\s*y\s*$", re.IGNORECASE)
_ENTRE_PREFIX_RE = re.compile(r"\bentre\s+$", re.IGNORECASE)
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

    # Propagate percentage kind across Spanish ranges like 'entre 15 y 37 %',
    # '15 a 37 %', or '[15, 37]%', without misclassifying fraction denominators
    # such as '13/43 y 30.2%' as percentages.
    for idx in range(len(matches) - 1, 0, -1):
        prev_m = matches[idx - 1]
        curr_m = matches[idx]
        between = cleaned[prev_m.end() : curr_m.start()]
        before_prev = cleaned[: prev_m.start()]
        is_fraction_denominator = before_prev.rstrip().endswith("/")
        if kinds[idx] == "percentage" and not is_fraction_denominator:
            if _RANGE_CONNECTOR_RE.match(between):
                kinds[idx - 1] = "percentage"
            elif _AND_CONNECTOR_RE.match(between) and _ENTRE_PREFIX_RE.search(before_prev):
                kinds[idx - 1] = "percentage"
        if _BRACKET_CONNECTOR_RE.match(between) and not is_fraction_denominator:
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

    overview_lines: list[str] = [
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
        overview_lines.append(
            f"Resumen global: incomprensión observada de "
            f"{_fmt_pct(totals['globalIncomprehensionPct'])} "
            f"({totals['globalIncomprehensionCount']}/{totals['totalQuickResponses']}); "
            f"afecto negativo observado de {_fmt_pct(totals['globalNegativeAffectPct'])} "
            f"({totals['globalNegativeAffectCount']}/{totals['totalQuickResponses']}). "
            f"Estimación bayesiana calculada con {prior_note}."
        )
    else:
        overview_lines.append(
            "No se registraron respuestas rápidas durante la sesión; todos los "
            "segmentos se reportan sin evidencia suficiente de consulta rápida."
        )

    counts = totals["segmentsByClassification"]
    overview_lines.append(
        f"Distribución de estados: {counts['atencion_sugerida']} con atención sugerida, "
        f"{counts['sin_alertas']} sin alertas y {counts['datos_insuficientes']} con "
        "datos insuficientes."
    )

    segment_lines: list[str] = []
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

        parts = [f'- Segmento {seg_num} ("{title}", {seg_type}):']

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
            elif not aula_hidden and dist_hidden:
                parts.append(
                    f"Modalidad aula: {aula_n} respuestas "
                    f"({_fmt_pct(float(aula['incomprehensionPct']))} incomprensión, "
                    f"{_fmt_pct(float(aula['negativeAffectPct']))} afecto negativo); "
                    f"modalidad distancia omitida para proteger el anonimato "
                    f"(menos de {settings.anonymity_min_n} respuestas)."
                )
            elif aula_hidden and not dist_hidden:
                parts.append(
                    f"Modalidad distancia: {dist_n} respuestas "
                    f"({_fmt_pct(float(distancia['incomprehensionPct']))} incomprensión, "
                    f"{_fmt_pct(float(distancia['negativeAffectPct']))} afecto negativo); "
                    f"modalidad aula omitida para proteger el anonimato "
                    f"(menos de {settings.anonymity_min_n} respuestas)."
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

        segment_lines.append(" ".join(parts))

    footnote = (
        "Nota: estas estimaciones y sugerencias orientan la reflexión docente y "
        "no sustituyen su criterio pedagógico."
    )
    blocks: list[str] = ["\n".join(overview_lines)]
    if segment_lines:
        blocks.append("\n".join(segment_lines))
    blocks.append(footnote)
    return "\n\n".join(blocks)


def _extract_error_detail(exc: Exception, api_key: str) -> tuple[str, str]:
    """Build sanitized (fallback_reason, log_detail) without ever leaking secrets."""
    secret = api_key.strip()
    if isinstance(exc, httpx.HTTPStatusError) and exc.response is not None:
        status_code = exc.response.status_code
        api_msg = ""
        try:
            body = exc.response.json()
            if isinstance(body, dict):
                err_obj = body.get("error")
                if isinstance(err_obj, dict) and err_obj.get("message"):
                    api_msg = str(err_obj["message"]).strip()
        except Exception:  # noqa: BLE001
            api_msg = (exc.response.text or "").strip()
        api_msg = " ".join(api_msg.split())[:260]
        if secret:
            api_msg = api_msg.replace(secret, "<REDACTED>")
        reason = f"llm_error: HTTPStatusError ({status_code})"
        detail = f"HTTP {status_code}: {api_msg}" if api_msg else f"HTTP {status_code}"
        return reason, detail

    detail = " ".join(str(exc).split())[:260]
    if secret:
        detail = detail.replace(secret, "<REDACTED>")
    return f"llm_error: {type(exc).__name__}", detail or type(exc).__name__


async def call_gemini_api(
    anonymous_payload: dict[str, Any],
    settings: Settings,
) -> str:
    """Invoke Gemini generateContent API over HTTPS with anonymous JSON only."""
    url = f"{settings.gemini_base_url}/models/{settings.gemini_model}:generateContent"
    user_prompt = (
        "Redacta el resumen ejecutivo en texto plano siguiendo EXACTAMENTE los 3 bloques "
        "separados por línea en blanco (1. panorama general sin viñetas, 2. una línea "
        "'- Segmento N (\"Título exacto\", tipo): ...' por segmento, 3. línea final 'Nota: ...') "
        "y usando únicamente las cifras exactas del siguiente JSON anónimo:\n"
        f"```json\n{json.dumps(anonymous_payload, ensure_ascii=False)}\n```"
    )
    generation_config: dict[str, Any] = {
        "temperature": settings.llm_temperature,
        "maxOutputTokens": settings.llm_max_output_tokens,
    }
    model_lower = settings.gemini_model.lower()
    if "2.5-flash" in model_lower:
        generation_config["thinkingConfig"] = {"thinkingBudget": 0}
    elif model_lower.startswith("gemini-3"):
        generation_config["thinkingConfig"] = {"thinkingLevel": "minimal"}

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
    first_candidate = candidates[0]
    finish_reason = first_candidate.get("finishReason")
    if finish_reason == "MAX_TOKENS":
        logger.warning(
            "Gemini API response hit MAX_TOKENS (model=%s, maxOutputTokens=%d).",
            settings.gemini_model,
            settings.llm_max_output_tokens,
        )
    parts = ((first_candidate.get("content") or {}).get("parts")) or []
    text = "".join(
        p.get("text", "")
        for p in parts
        if isinstance(p, dict) and not p.get("thought")
    ).strip()
    if not text:
        raise ValueError(
            f"Gemini API returned empty text (finishReason={finish_reason or 'unknown'})"
        )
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
        reason = (
            "llm_provider_template"
            if provider == "template"
            else f"llm_provider_unsupported:{provider}"
            if provider != "gemini"
            else "llm_not_configured"
        )
        logger.warning(
            "Layer 4 fallback to deterministic template (reason=%s, provider=%s, model=%s).",
            reason,
            provider,
            settings.gemini_model,
        )
        return NarrativeResult(
            narrative_text=fallback_text,
            narrative_source="template",
            passed_verification=True,
            llm_attempted=False,
            llm_verification_passed=None,
            fallback_reason=reason,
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
        fallback_reason, error_detail = _extract_error_detail(exc, settings.gemini_api_key)
        logger.warning(
            "Layer 4 LLM generation failed (model=%s, reason=%s, detail=%s); falling back to template.",
            settings.gemini_model,
            fallback_reason,
            error_detail,
        )
        return NarrativeResult(
            narrative_text=fallback_text,
            narrative_source="template",
            passed_verification=True,
            llm_attempted=True,
            llm_verification_passed=False,
            fallback_reason=fallback_reason,
        )

    verification = verify_narrative_numbers(
        draft,
        pools,
        tolerance_pct=settings.numeric_tolerance_pct,
    )
    if verification.passed:
        logger.info(
            "Layer 4 LLM narrative passed numeric verification (model=%s, checked_tokens=%d).",
            settings.gemini_model,
            len(verification.extracted),
        )
        return NarrativeResult(
            narrative_text=draft.strip(),
            narrative_source="llm",
            passed_verification=True,
            llm_attempted=True,
            llm_verification_passed=True,
        )

    unverified_summary = [
        {"raw": t.raw, "value": t.value, "kind": t.kind}
        for t in verification.unverified
    ]
    draft_preview = " ".join(draft.split())[:300]
    logger.warning(
        "Layer 4 LLM draft rejected by numeric verifier (model=%s, reason=%s, unverified=%s, preview=%r); falling back to template.",
        settings.gemini_model,
        verification.reason,
        unverified_summary,
        draft_preview,
    )
    return NarrativeResult(
        narrative_text=fallback_text,
        narrative_source="template",
        passed_verification=True,
        llm_attempted=True,
        llm_verification_passed=False,
        fallback_reason=verification.reason,
    )
