"""Unit tests for Layer 4: LLM privacy, strict numeric verifier, and template fallback."""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest

from app.bayesian import BetaPrior, apply_hybrid_anonymity, estimate_beta_binomial
from app.classifier import classify_segment
from app.config import Settings
from app.narrative import (
    build_deterministic_template,
    build_llm_anonymous_payload,
    call_gemini_api,
    collect_allowed_numeric_pools,
    generate_verified_narrative,
    verify_narrative_numbers,
)
from app.suggestions import evaluate_suggestions


def _make_sample_segments_analysis() -> list[dict[str, Any]]:
    prior_comp = BetaPrior(alpha=3.0, beta=17.0, source="empirical_course_history", effective_weight=20.0)
    prior_aff = BetaPrior(alpha=2.0, beta=18.0, source="empirical_course_history", effective_weight=20.0)

    # Segment 0: 3/10 incomprehension, 1/10 negative affect, aula=3 (hidden! 1/3 = 33.3%), distancia=7 (visible)
    comp_est = estimate_beta_binomial(3, 10, prior_comp, threshold=0.25)
    aff_est = estimate_beta_binomial(1, 10, prior_aff, threshold=0.25)
    raw_mod = {
        "aula": {
            "quickResponsesCount": 3,
            "incomprehensionCount": 1,  # 33.33% - MUST remain hidden and unallowed!
            "negativeAffectCount": 0,
        },
        "distancia": {
            "quickResponsesCount": 7,
            "incomprehensionCount": 2,  # 28.57%
            "negativeAffectCount": 1,  # 14.29%
        },
    }
    sanitized_mod, mod_gap = apply_hybrid_anonymity(raw_mod, min_n=5)
    cls = classify_segment(
        10,
        comp_est["probAboveThreshold"],
        aff_est["probAboveThreshold"],
        posterior_incomprehension=comp_est["posteriorMean"],
        posterior_negative_affect=aff_est["posteriorMean"],
    )
    sugs = evaluate_suggestions(
        classification=cls,
        segment_type="actividad",
        planned_duration_min=15.0,
        actual_duration_min=18.0,
        anticipated_difficulty=True,
    )
    return [
        {
            "segmentIndex": 0,
            "order": 0,
            "title": "Unidad 2: Grafos dirigidos",
            "type": "actividad",
            "status": "completed",
            "plannedDurationMin": 15.0,
            "actualDurationMin": 18.0,
            "durationDeltaMin": 3.0,
            "anticipatedDifficulty": True,
            "classification": cls.state,
            "suggestions": sugs,
            "rawMetrics": {
                "segmentIndex": 0,
                "title": "Unidad 2: Grafos dirigidos",
                "type": "actividad",
                "objective": "TEXTO_LIBRE_OBJETIVO_NO_ENVIAR",
                "connectedCount": 25,
                "quickResponses": {
                    "total": 10,
                    "responseRate": 0.4,
                    "incomprehensionCount": 3,
                    "incomprehensionRate": 0.3,
                    "negativeAffectCount": 1,
                    "negativeAffectRate": 0.1,
                },
                "modalityBreakdown": sanitized_mod,
            },
            "analytics": {
                "source": "bayesian_service",
                "classification": cls.state,
                "classificationLabel": cls.label,
                "alertDimensions": list(cls.alert_dimensions),
                "riskLevel": cls.risk_level,
                "posteriorIncomprehension": comp_est["posteriorMean"],
                "posteriorNegativeAffect": aff_est["posteriorMean"],
                "comprehension": comp_est,
                "affective": aff_est,
                "modalityBreakdown": sanitized_mod,
                "modalityGap": mod_gap,
                "durationDeltaMin": 3.0,
                "suggestions": sugs,
            },
        }
    ]


def test_anonymous_payload_strips_ids_free_text_and_hidden_modality_metrics() -> None:
    settings = Settings()
    segs = _make_sample_segments_analysis()
    payload = build_llm_anonymous_payload(
        session_number=2,
        course_modality="hybrid",
        connected_count=25,
        closed_sessions_count=1,
        prior_source="empirical_course_history",
        segments_analysis=segs,
        settings=settings,
    )
    serialized = json.dumps(payload, ensure_ascii=False)
    assert "roomId" not in serialized
    assert "courseId" not in serialized
    assert "userId" not in serialized
    assert "TEXTO_LIBRE_OBJETIVO_NO_ENVIAR" not in serialized
    assert "33.3" not in serialized

    aula_entry = payload["segments"][0]["modalityComparison"]["aula"]
    assert aula_entry["hiddenForAnonymity"] is True
    assert "incomprehensionPct" not in aula_entry
    assert "respondedCount" not in aula_entry

    dist_entry = payload["segments"][0]["modalityComparison"]["distancia"]
    assert dist_entry["hiddenForAnonymity"] is False
    assert dist_entry["respondedCount"] == 7


def test_deterministic_template_passes_strict_numeric_verification() -> None:
    settings = Settings()
    segs = _make_sample_segments_analysis()
    pools = collect_allowed_numeric_pools(
        session_number=2,
        connected_count=25,
        closed_sessions_count=1,
        prior_source="empirical_course_history",
        segments_analysis=segs,
        settings=settings,
    )
    text = build_deterministic_template(
        session_number=2,
        course_modality="hybrid",
        connected_count=25,
        closed_sessions_count=1,
        prior_source="empirical_course_history",
        segments_analysis=segs,
        settings=settings,
    )
    res = verify_narrative_numbers(text, pools, tolerance_pct=0.5)
    assert res.passed is True, f"Template failed verifier: {res.reason}"

    blocks = text.split("\n\n")
    assert len(blocks) == 3
    assert blocks[0].startswith("Sesión #2")
    assert blocks[1].startswith('- Segmento 1 ("Unidad 2: Grafos dirigidos", actividad):')
    assert "Modalidad distancia: 7 respuestas" in blocks[1]
    assert "modalidad aula omitida para proteger el anonimato" in blocks[1]
    assert "33.3" not in text
    assert blocks[2].startswith("Nota:")


def test_verifier_accepts_valid_llm_draft_within_half_pct_point_tolerance() -> None:
    settings = Settings()
    segs = _make_sample_segments_analysis()
    pools = collect_allowed_numeric_pools(
        session_number=2,
        connected_count=25,
        closed_sessions_count=1,
        prior_source="empirical_course_history",
        segments_analysis=segs,
        settings=settings,
    )
    # posteriorMean = 20.0%, CI95 = [8.01%, 35.83%], prob = 0.2305, responseRate = 40.0%
    valid_draft = (
        'En la sesión 2 de MoTE-2, el segmento "Unidad 2: Grafos dirigidos" tuvo una '
        "duración prevista de 15 min y real de 18 min. Respondieron 10 de 25 estudiantes "
        "(40 %). En incomprensión se registraron 3 respuestas (30 %), con estimación "
        "bayesiana de 20,4 % (intervalo de credibilidad del 95 %: entre 8 y 36 %) y "
        "probabilidad 0,23 de superar el umbral del 25 %. La modalidad aula se omitió "
        "por tener menos de 5 respuestas."
    )
    res = verify_narrative_numbers(valid_draft, pools, tolerance_pct=0.5)
    assert res.passed is True, f"Unexpected rejection: {res.reason}"

    # Fraction denominator followed by 'y XX%' must stay scalar (not misparsed as XX%)
    fraction_and_pct = (
        'En la sesión 2, el segmento "Unidad 2: Grafos dirigidos" registró '
        "incomprensión de 3/10 y 30.0%, con afecto negativo de 1/10 y 10.0%."
    )
    res_frac = verify_narrative_numbers(fraction_and_pct, pools, tolerance_pct=0.5)
    assert res_frac.passed is True, f"Fraction denominator misparsed: {res_frac.reason}"

    bad_fraction = (
        'En la sesión 2, el segmento "Unidad 2: Grafos dirigidos" registró '
        "incomprensión de 3/99 y 30.0%."
    )
    res_bad_frac = verify_narrative_numbers(bad_fraction, pools, tolerance_pct=0.5)
    assert res_bad_frac.passed is False


@pytest.mark.parametrize(
    "hallucinated_text",
    [
        # Invented percentage way off
        'En la sesión 2, el segmento "Unidad 2: Grafos dirigidos" alcanzó 47.5 % de incomprensión.',
        # Percentage beyond ±0.5 pp tolerance (20.0% -> 20.6%)
        'En la sesión 2, la estimación bayesiana de incomprensión fue de 20.6 % (umbral 25 %).',
        # Invented integer count
        'En la sesión 2 respondieron 99 estudiantes durante la actividad principal.',
        # Invented posterior probability
        'En la sesión 2 la probabilidad de superar el umbral del 25 % fue de 0.64.',
        # Leaked hidden modality percentage (1/3 = 33.3% in aula with n=3 < 5)
        'En la sesión 2, el subgrupo de aula presentó 33.3 % de incomprensión.',
        # Too short / empty
        "   ",
    ],
)
def test_verifier_rejects_invented_or_out_of_tolerance_numbers(
    hallucinated_text: str,
) -> None:
    settings = Settings()
    segs = _make_sample_segments_analysis()
    pools = collect_allowed_numeric_pools(
        session_number=2,
        connected_count=25,
        closed_sessions_count=1,
        prior_source="empirical_course_history",
        segments_analysis=segs,
        settings=settings,
    )
    res = verify_narrative_numbers(hallucinated_text, pools, tolerance_pct=0.5)
    assert res.passed is False


@pytest.mark.anyio
async def test_generate_verified_narrative_falls_back_when_llm_invents_number() -> None:
    settings = Settings(llm_provider="gemini", gemini_api_key="fake-valid-key-123")
    segs = _make_sample_segments_analysis()

    async def hallucinating_llm(_payload: dict[str, Any], _cfg: Settings) -> str:
        return (
            'Sesión 2: en "Unidad 2: Grafos dirigidos" el 88.5 % de los estudiantes '
            "no comprendió el tema y respondieron 42 personas."
        )

    result = await generate_verified_narrative(
        session_number=2,
        course_modality="hybrid",
        connected_count=25,
        closed_sessions_count=1,
        prior_source="empirical_course_history",
        segments_analysis=segs,
        settings=settings,
        llm_caller=hallucinating_llm,
    )
    assert result.narrative_source == "template"
    assert result.passed_verification is True
    assert result.llm_attempted is True
    assert result.llm_verification_passed is False
    assert "88.5" not in result.narrative_text
    assert "42" not in result.narrative_text


@pytest.mark.anyio
async def test_generate_verified_narrative_falls_back_on_timeout() -> None:
    settings = Settings(llm_provider="gemini", gemini_api_key="fake-valid-key-123")
    segs = _make_sample_segments_analysis()

    async def timeout_llm(_payload: dict[str, Any], _cfg: Settings) -> str:
        raise httpx.ReadTimeout("timed out after 10s")

    result = await generate_verified_narrative(
        session_number=2,
        course_modality="hybrid",
        connected_count=25,
        closed_sessions_count=1,
        prior_source="empirical_course_history",
        segments_analysis=segs,
        settings=settings,
        llm_caller=timeout_llm,
    )
    assert result.narrative_source == "template"
    assert result.passed_verification is True
    assert result.llm_attempted is True
    assert result.llm_verification_passed is False
    assert result.fallback_reason == "llm_error: ReadTimeout"


@pytest.mark.anyio
async def test_generate_verified_narrative_accepts_verified_llm_text() -> None:
    settings = Settings(llm_provider="gemini", gemini_api_key="fake-valid-key-123")
    segs = _make_sample_segments_analysis()

    expected_text = (
        'En la sesión 2, el segmento "Unidad 2: Grafos dirigidos" registró 10 de 25 '
        "respuestas (40 %). La incomprensión estimada es 20 % (IC 95 %: 8 % a 36 %), "
        "probabilidad 0.23 de superar el 25 %. Sugerencia: Mantener la estrategia "
        "utilizada en ese segmento."
    )

    async def good_llm(_payload: dict[str, Any], _cfg: Settings) -> str:
        return expected_text

    result = await generate_verified_narrative(
        session_number=2,
        course_modality="hybrid",
        connected_count=25,
        closed_sessions_count=1,
        prior_source="empirical_course_history",
        segments_analysis=segs,
        settings=settings,
        llm_caller=good_llm,
    )
    assert result.narrative_source == "llm"
    assert result.passed_verification is True
    assert result.llm_attempted is True
    assert result.llm_verification_passed is True
    assert result.narrative_text == expected_text


@pytest.mark.anyio
async def test_placeholder_api_key_or_template_provider_skips_llm() -> None:
    segs = _make_sample_segments_analysis()
    called = False

    async def should_not_run(_payload: dict[str, Any], _cfg: Settings) -> str:
        nonlocal called
        called = True
        return "unreachable"

    # Placeholder key without injected caller
    cfg_placeholder = Settings(llm_provider="gemini", gemini_api_key="clave")
    assert cfg_placeholder.llm_enabled is False
    res_ph = await generate_verified_narrative(
        session_number=2,
        course_modality="online",
        connected_count=25,
        closed_sessions_count=1,
        prior_source="empirical_course_history",
        segments_analysis=segs,
        settings=cfg_placeholder,
    )
    assert res_ph.narrative_source == "template"
    assert res_ph.llm_attempted is False

    # Explicit LLM_PROVIDER=template skips even injected caller
    cfg_tpl = Settings(llm_provider="template", gemini_api_key="real-looking-key")
    res_tpl = await generate_verified_narrative(
        session_number=2,
        course_modality="online",
        connected_count=25,
        closed_sessions_count=1,
        prior_source="empirical_course_history",
        segments_analysis=segs,
        settings=cfg_tpl,
        llm_caller=should_not_run,
    )
    assert called is False
    assert res_tpl.narrative_source == "template"
    assert res_tpl.passed_verification is True


@pytest.mark.anyio
async def test_call_gemini_api_sends_header_and_temperature(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, Any] = {}

    class FakeAsyncClient:
        def __init__(self, *, timeout: float) -> None:
            captured["timeout"] = timeout

        async def __aenter__(self) -> "FakeAsyncClient":
            return self

        async def __aexit__(self, *_args: Any) -> None:
            return None

        async def post(self, url: str, *, json: dict[str, Any], headers: dict[str, str]) -> httpx.Response:
            captured["url"] = url
            captured["json"] = json
            captured["headers"] = headers
            return httpx.Response(
                200,
                request=httpx.Request("POST", url),
                json={
                    "candidates": [
                        {"content": {"parts": [{"text": "Resumen generado por Gemini."}]}}
                    ]
                },
            )

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)
    cfg = Settings(
        gemini_api_key="secret-test-key",
        gemini_model="gemini-2.5-flash",
        llm_temperature=0.2,
        llm_timeout_seconds=10.0,
    )
    out = await call_gemini_api({"sessionNumber": 1}, cfg)
    assert out == "Resumen generado por Gemini."
    assert captured["timeout"] == 10.0
    assert captured["headers"]["x-goog-api-key"] == "secret-test-key"
    assert "secret-test-key" not in captured["url"]
    assert captured["url"].endswith("/models/gemini-2.5-flash:generateContent")
    assert captured["json"]["generationConfig"]["temperature"] == 0.2
    assert captured["json"]["generationConfig"]["thinkingConfig"] == {"thinkingBudget": 0}


@pytest.mark.anyio
async def test_call_gemini_api_uses_minimal_thinking_for_gemini3_and_skips_thought_parts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, Any] = {}

    class FakeAsyncClient:
        def __init__(self, *, timeout: float) -> None:
            captured["timeout"] = timeout

        async def __aenter__(self) -> "FakeAsyncClient":
            return self

        async def __aexit__(self, *_args: Any) -> None:
            return None

        async def post(self, url: str, *, json: dict[str, Any], headers: dict[str, str]) -> httpx.Response:
            captured["url"] = url
            captured["json"] = json
            captured["headers"] = headers
            return httpx.Response(
                200,
                request=httpx.Request("POST", url),
                json={
                    "candidates": [
                        {
                            "finishReason": "STOP",
                            "content": {
                                "parts": [
                                    {"text": "razonamiento interno 999%", "thought": True},
                                    {"text": "Resumen final limpio."},
                                ]
                            },
                        }
                    ]
                },
            )

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)
    cfg = Settings(
        gemini_api_key="secret-test-key",
        gemini_model="gemini-3.5-flash-lite",
    )
    out = await call_gemini_api({"sessionNumber": 1}, cfg)
    assert out == "Resumen final limpio."
    assert captured["url"].endswith("/models/gemini-3.5-flash-lite:generateContent")
    assert captured["json"]["generationConfig"]["thinkingConfig"] == {
        "thinkingLevel": "minimal"
    }


@pytest.mark.anyio
async def test_fallback_logs_exact_reason_and_redacts_api_key(
    caplog: pytest.LogCaptureFixture,
) -> None:
    secret = "AQ.super-secret-test-key-98765"
    settings = Settings(
        llm_provider="gemini",
        gemini_api_key=secret,
        gemini_model="gemini-3.5-flash-lite",
    )
    segs = _make_sample_segments_analysis()

    async def failing_http_llm(_payload: dict[str, Any], _cfg: Settings) -> str:
        req = httpx.Request("POST", "https://generativelanguage.googleapis.com/v1beta/models/test")
        resp = httpx.Response(
            404,
            request=req,
            json={"error": {"code": 404, "message": f"Model deprecated for key {secret}"}},
        )
        raise httpx.HTTPStatusError("404 Not Found", request=req, response=resp)

    with caplog.at_level("WARNING", logger="app.narrative"):
        res_http = await generate_verified_narrative(
            session_number=2,
            course_modality="hybrid",
            connected_count=25,
            closed_sessions_count=1,
            prior_source="empirical_course_history",
            segments_analysis=segs,
            settings=settings,
            llm_caller=failing_http_llm,
        )

    assert res_http.narrative_source == "template"
    assert res_http.fallback_reason == "llm_error: HTTPStatusError (404)"
    assert "Model deprecated" in caplog.text
    assert secret not in caplog.text
    assert "<REDACTED>" in caplog.text

    caplog.clear()

    async def bad_num_llm(_payload: dict[str, Any], _cfg: Settings) -> str:
        return "Sesión #2 con 77.7% de incomprensión inventada en todos los bloques."

    with caplog.at_level("WARNING", logger="app.narrative"):
        res_bad = await generate_verified_narrative(
            session_number=2,
            course_modality="hybrid",
            connected_count=25,
            closed_sessions_count=1,
            prior_source="empirical_course_history",
            segments_analysis=segs,
            settings=settings,
            llm_caller=bad_num_llm,
        )

    assert res_bad.narrative_source == "template"
    assert "77.7%" in (res_bad.fallback_reason or "")
    assert "77.7%" in caplog.text
    assert "rejected by numeric verifier" in caplog.text
