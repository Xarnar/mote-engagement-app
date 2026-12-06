"""FastAPI entry point for the MoTE-2 analytical microservice."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI

from app.bayesian import (
    apply_hybrid_anonymity,
    build_empirical_prior,
    estimate_beta_binomial,
)
from app.classifier import classify_segment
from app.config import Settings, load_settings
from app.narrative import LLMCaller, generate_verified_narrative
from app.schemas import (
    AnalyzeSessionRequest,
    AnalyzeSessionResponse,
    HealthResponse,
)
from app.suggestions import evaluate_suggestions


def _round2(value: float) -> float:
    return round(float(value), 2)


async def analyze_session_pipeline(
    payload: AnalyzeSessionRequest,
    settings: Settings,
    *,
    llm_caller: LLMCaller | None = None,
) -> AnalyzeSessionResponse:
    """Execute the 4-layer analytical pipeline for one closed session."""
    history_dict = payload.courseHistory.model_dump() if payload.courseHistory else None
    closed_sessions_count = int(
        (history_dict or {}).get("closedSessionsCount") or 0
    )

    # Layer 1 priors (uniform Beta(1, 1) on first session; scaled empirical prior otherwise)
    comp_prior = build_empirical_prior(
        history_dict,
        dimension="comprehension",
        effective_weight=settings.prior_effective_weight,
    )
    aff_prior = build_empirical_prior(
        history_dict,
        dimension="affective",
        effective_weight=settings.prior_effective_weight,
    )

    segments_analysis: list[dict[str, Any]] = []
    for seg in payload.segments:
        raw_seg = seg.model_dump()
        qr = seg.quickResponses
        n = int(qr.total)
        k_comp = int(qr.incomprehensionCount)
        k_aff = int(qr.negativeAffectCount)

        # Layer 1: Bayesian Beta-Binomial posteriors + Wilson reference CI + anonymity
        comp_est = estimate_beta_binomial(
            k=k_comp,
            n=n,
            prior=comp_prior,
            threshold=settings.alert_threshold,
            credible_level=settings.credible_interval_level,
        )
        aff_est = estimate_beta_binomial(
            k=k_aff,
            n=n,
            prior=aff_prior,
            threshold=settings.alert_threshold,
            credible_level=settings.credible_interval_level,
        )

        raw_modality = {
            k: v.model_dump() for k, v in (seg.modalityBreakdown or {}).items()
        }
        sanitized_modality, modality_gap = apply_hybrid_anonymity(
            raw_modality,
            min_n=settings.anonymity_min_n,
        )
        # Preserve sanitized modality breakdown inside rawMetrics to prevent
        # small-subgroup percentage leakage in persisted SessionReport documents,
        # while keeping aggregate quickResponses intact for CourseService.getCourseHistory.
        raw_seg["modalityBreakdown"] = sanitized_modality

        # Layer 2: Segment classification
        classification = classify_segment(
            n_responses=n,
            prob_incomprehension_above_threshold=comp_est["probAboveThreshold"],
            prob_negative_affect_above_threshold=aff_est["probAboveThreshold"],
            min_responses=settings.min_responses,
            probability_threshold=settings.alert_probability_threshold,
            posterior_incomprehension=comp_est["posteriorMean"],
            posterior_negative_affect=aff_est["posteriorMean"],
            alert_threshold=settings.alert_threshold,
        )

        # Duration delta (descriptive arithmetic)
        duration_delta_min: float | None = None
        if seg.actualDurationMin is not None and seg.plannedDurationMin is not None:
            duration_delta_min = _round2(seg.actualDurationMin - seg.plannedDurationMin)

        # Layer 3: Closed deterministic catalog of suggestions
        suggestions = evaluate_suggestions(
            classification=classification,
            segment_type=seg.type,
            planned_duration_min=seg.plannedDurationMin,
            actual_duration_min=seg.actualDurationMin,
            anticipated_difficulty=bool(seg.anticipatedDifficulty),
        )

        segments_analysis.append(
            {
                "segmentIndex": seg.segmentIndex,
                "order": seg.order if seg.order is not None else seg.segmentIndex,
                "title": seg.title,
                "type": seg.type,
                "status": seg.status,
                "plannedDurationMin": seg.plannedDurationMin,
                "actualDurationMin": seg.actualDurationMin,
                "durationDeltaMin": duration_delta_min,
                "anticipatedDifficulty": bool(seg.anticipatedDifficulty),
                "classification": classification.state,
                "suggestions": suggestions,
                "rawMetrics": raw_seg,
                "analytics": {
                    "source": "bayesian_service",
                    "classification": classification.state,
                    "classificationLabel": classification.label,
                    "alertDimensions": list(classification.alert_dimensions),
                    "comprehensionAlert": classification.comprehension_alert,
                    "affectiveAlert": classification.affective_alert,
                    "riskLevel": classification.risk_level,
                    "posteriorIncomprehension": comp_est["posteriorMean"],
                    "posteriorNegativeAffect": aff_est["posteriorMean"],
                    "comprehension": comp_est,
                    "affective": aff_est,
                    "modalityBreakdown": sanitized_modality,
                    "modalityGap": modality_gap,
                    "durationDeltaMin": duration_delta_min,
                    "suggestions": suggestions,
                },
            }
        )

    course_modality = payload.course.modality if payload.course else (
        (history_dict or {}).get("modality")
    )

    # Layer 4: LLM narrative + strict numeric verifier + deterministic fallback
    narrative_result = await generate_verified_narrative(
        session_number=payload.sessionNumber,
        course_modality=course_modality,
        connected_count=payload.connectedCount,
        closed_sessions_count=closed_sessions_count,
        prior_source=comp_prior.source,
        segments_analysis=segments_analysis,
        settings=settings,
        llm_caller=llm_caller,
    )

    return AnalyzeSessionResponse(
        segmentsAnalysis=segments_analysis,
        narrativeText=narrative_result.narrative_text,
        narrativeSource=narrative_result.narrative_source,
        passedVerification=narrative_result.passed_verification,
        metadata={
            "serviceVersion": settings.service_version,
            "priorSource": comp_prior.source,
            "closedSessionsCount": closed_sessions_count,
            "alertThreshold": settings.alert_threshold,
            "alertProbabilityThreshold": settings.alert_probability_threshold,
            "priorEffectiveWeight": settings.prior_effective_weight,
            "minResponses": settings.min_responses,
            "anonymityMinN": settings.anonymity_min_n,
            "llmAttempted": narrative_result.llm_attempted,
            "llmVerificationPassed": narrative_result.llm_verification_passed,
            "fallbackReason": narrative_result.fallback_reason,
        },
    )


def create_app(
    settings: Settings | None = None,
    *,
    llm_caller: LLMCaller | None = None,
) -> FastAPI:
    """FastAPI application factory (supports dependency injection in tests)."""
    app_settings = settings or load_settings()

    app = FastAPI(
        title="MoTE-2 Analytics Service",
        description=(
            "Microservicio analítico probabilístico Beta-Binomial (4 capas) "
            "para informes post-sesión de MoTE-2."
        ),
        version=app_settings.service_version,
    )

    @app.get("/health", response_model=HealthResponse, tags=["health"])
    async def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service=app_settings.service_name,
            version=app_settings.service_version,
            llmProvider=app_settings.llm_provider,
            llmConfigured=app_settings.llm_enabled,
            model=app_settings.gemini_model,
        )

    @app.post(
        "/api/v1/analyze-session",
        response_model=AnalyzeSessionResponse,
        tags=["analytics"],
    )
    async def analyze_session(
        payload: AnalyzeSessionRequest,
    ) -> AnalyzeSessionResponse:
        return await analyze_session_pipeline(
            payload,
            app_settings,
            llm_caller=llm_caller,
        )

    return app


app = create_app()
