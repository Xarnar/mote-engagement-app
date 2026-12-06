"""Unit tests for Layer 1: Beta-Binomial Bayesian estimation, Wilson CI, and hybrid anonymity."""

from __future__ import annotations

import math

import pytest

from app.bayesian import (
    BetaPrior,
    apply_hybrid_anonymity,
    build_empirical_prior,
    estimate_beta_binomial,
    wilson_interval,
)


def test_first_session_uses_uniform_beta_1_1() -> None:
    prior_none = build_empirical_prior(None, "comprehension", effective_weight=20.0)
    assert prior_none.alpha == 1.0
    assert prior_none.beta == 1.0
    assert prior_none.source == "uniform_first_session"

    history_zero = {
        "closedSessionsCount": 0,
        "totals": {"totalQuickResponses": 0, "incomprehensionCount": 0},
        "bayesianPrior": {
            "comprehension": {"alpha": 1, "beta": 1, "successes": 0, "trials": 0, "meanRate": 0.5}
        },
    }
    prior_zero = build_empirical_prior(history_zero, "comprehension", effective_weight=20.0)
    assert prior_zero.alpha == 1.0
    assert prior_zero.beta == 1.0
    assert prior_zero.source == "uniform_first_session"


def test_second_session_without_prior_responses_falls_back_to_beta_1_1() -> None:
    history = {
        "closedSessionsCount": 2,
        "totals": {"totalQuickResponses": 0, "incomprehensionCount": 0, "negativeAffectCount": 0},
        "bayesianPrior": {
            "comprehension": {"alpha": 1, "beta": 1, "successes": 0, "trials": 0, "meanRate": 0.5},
            "affective": {"alpha": 1, "beta": 1, "successes": 0, "trials": 0, "meanRate": 0.5},
        },
    }
    prior = build_empirical_prior(history, "affective", effective_weight=20.0)
    assert prior.alpha == 1.0
    assert prior.beta == 1.0
    assert prior.source == "uniform_no_prior_responses"


def test_empirical_prior_scales_large_history_to_effective_weight_m() -> None:
    history = {
        "closedSessionsCount": 5,
        "bayesianPrior": {
            "comprehension": {
                "alpha": 151,
                "beta": 851,
                "successes": 150,
                "trials": 1000,
                "meanRate": 0.1507,
            },
            "affective": {
                "alpha": 201,
                "beta": 801,
                "successes": 200,
                "trials": 1000,
                "meanRate": 0.2006,
            },
        },
    }
    prior_comp = build_empirical_prior(history, "comprehension", effective_weight=20.0)
    assert prior_comp.source == "empirical_course_history"
    assert math.isclose(prior_comp.alpha, 3.0, rel_tol=1e-9)
    assert math.isclose(prior_comp.beta, 17.0, rel_tol=1e-9)
    assert math.isclose(prior_comp.alpha + prior_comp.beta, 20.0, rel_tol=1e-9)

    prior_aff = build_empirical_prior(history, "affective", effective_weight=10.0)
    assert math.isclose(prior_aff.alpha, 2.0, rel_tol=1e-9)
    assert math.isclose(prior_aff.beta, 8.0, rel_tol=1e-9)


def test_empirical_prior_clamps_boundary_rates_to_proper_beta() -> None:
    history_zero_rate = {
        "closedSessionsCount": 2,
        "totals": {"totalQuickResponses": 40, "incomprehensionCount": 0, "negativeAffectCount": 40},
    }
    p_low = build_empirical_prior(history_zero_rate, "comprehension", effective_weight=20.0)
    p_high = build_empirical_prior(history_zero_rate, "affective", effective_weight=20.0)
    assert p_low.alpha > 0.0 and p_low.beta > 0.0
    assert p_high.alpha > 0.0 and p_high.beta > 0.0
    assert math.isclose(p_low.alpha + p_low.beta, 20.0, rel_tol=1e-9)
    assert math.isclose(p_high.alpha + p_high.beta, 20.0, rel_tol=1e-9)

    # Ensure scipy.stats.beta ppf stays finite even when current segment is 0/0 or 0/10
    est = estimate_beta_binomial(0, 10, p_low, threshold=0.25)
    assert 0.0 <= est["credibleInterval95"]["lower"] < est["credibleInterval95"]["upper"] <= 1.0


def test_reproduces_figure_1_and_section_8_from_mote2_design_doc() -> None:
    """Validate against exact reference numbers in MoTE2_modulo_ciencia_de_datos_v2.docx."""
    prior = BetaPrior(alpha=3.0, beta=17.0, source="empirical_course_history", effective_weight=20.0)

    # Segmento A: 3 de 10 -> cruda 30%, Wilson 11% a 60%, Modelo 20% (8% a 36%), P(>25%) = 0.23
    seg_a = estimate_beta_binomial(k=3, n=10, prior=prior, threshold=0.25)
    assert seg_a["rawRate"] == pytest.approx(0.30, abs=1e-4)
    assert seg_a["posteriorMean"] == pytest.approx(0.20, abs=1e-4)
    assert seg_a["credibleInterval95"]["lower"] == pytest.approx(0.08, abs=0.005)
    assert seg_a["credibleInterval95"]["upper"] == pytest.approx(0.36, abs=0.005)
    assert seg_a["probAboveThreshold"] == pytest.approx(0.23, abs=0.01)
    assert seg_a["wilsonInterval95"]["lower"] == pytest.approx(0.1078, abs=0.002)
    assert seg_a["wilsonInterval95"]["upper"] == pytest.approx(0.6032, abs=0.002)

    # Segmento B: 12 de 40 -> cruda 30%, Wilson 18% a 45%, Modelo 25% (15% a 37%), P(>25%) = 0.48
    seg_b = estimate_beta_binomial(k=12, n=40, prior=prior, threshold=0.25)
    assert seg_b["rawRate"] == pytest.approx(0.30, abs=1e-4)
    assert seg_b["posteriorMean"] == pytest.approx(0.25, abs=1e-4)
    assert seg_b["credibleInterval95"]["lower"] == pytest.approx(0.15, abs=0.005)
    assert seg_b["credibleInterval95"]["upper"] == pytest.approx(0.37, abs=0.005)
    assert seg_b["probAboveThreshold"] == pytest.approx(0.48, abs=0.01)
    assert seg_b["wilsonInterval95"]["lower"] == pytest.approx(0.1805, abs=0.002)
    assert seg_b["wilsonInterval95"]["upper"] == pytest.approx(0.4546, abs=0.002)

    # Sección 8 risk example: 9 de 10 -> media 40%, P(>25%) = 0.96
    seg_risk = estimate_beta_binomial(k=9, n=10, prior=prior, threshold=0.25)
    assert seg_risk["posteriorMean"] == pytest.approx(0.40, abs=1e-4)
    assert seg_risk["probAboveThreshold"] == pytest.approx(0.96, abs=0.01)


def test_wilson_interval_edge_cases() -> None:
    empty = wilson_interval(0, 0)
    assert empty["lower"] == 0.0 and empty["upper"] == 1.0 and empty["width"] == 1.0

    all_zero = wilson_interval(0, 20)
    assert all_zero["lower"] == 0.0 and 0.1 < all_zero["upper"] < 0.25

    all_one = wilson_interval(20, 20)
    assert 0.75 < all_one["lower"] < 0.9 and all_one["upper"] == 1.0


def test_hybrid_anonymity_hides_modalities_below_min_n() -> None:
    raw = {
        "aula": {
            "quickResponsesCount": 4,
            "incomprehensionCount": 2,
            "incomprehensionRate": 0.5,
            "negativeAffectCount": 1,
            "negativeAffectRate": 0.25,
            "activitiesCount": 10,
            "uniqueParticipants": 4,
        },
        "distancia": {
            "quickResponsesCount": 10,
            "incomprehensionCount": 3,
            "incomprehensionRate": 0.3,
            "negativeAffectCount": 2,
            "negativeAffectRate": 0.2,
            "activitiesCount": 15,
            "uniqueParticipants": 10,
        },
        "no_especificado": {
            "quickResponsesCount": 0,
            "incomprehensionCount": 0,
            "negativeAffectCount": 0,
        },
    }
    sanitized, gap = apply_hybrid_anonymity(raw, min_n=5)

    assert sanitized["aula"]["hiddenForAnonymity"] is True
    assert sanitized["aula"]["quickResponsesCount"] == 4
    assert sanitized["aula"]["incomprehensionRate"] is None
    assert sanitized["aula"]["incomprehensionPct"] is None
    assert sanitized["aula"]["incomprehensionCount"] is None
    assert sanitized["aula"]["negativeAffectRate"] is None
    assert sanitized["aula"]["negativeAffectCount"] is None

    assert sanitized["distancia"]["hiddenForAnonymity"] is False
    assert sanitized["distancia"]["incomprehensionRate"] == pytest.approx(0.3, abs=1e-4)
    assert sanitized["distancia"]["incomprehensionPct"] == pytest.approx(30.0, abs=1e-2)
    assert sanitized["distancia"]["negativeAffectRate"] == pytest.approx(0.2, abs=1e-4)

    # Gap must be suppressed when either aula or distancia is hidden
    assert gap is None


def test_hybrid_anonymity_exposes_gap_when_both_modalities_meet_min_n() -> None:
    raw = {
        "aula": {
            "quickResponsesCount": 5,
            "incomprehensionCount": 1,
            "negativeAffectCount": 1,
        },
        "distancia": {
            "quickResponsesCount": 8,
            "incomprehensionCount": 4,
            "negativeAffectCount": 2,
        },
    }
    sanitized, gap = apply_hybrid_anonymity(raw, min_n=5)
    assert sanitized["aula"]["hiddenForAnonymity"] is False
    assert sanitized["distancia"]["hiddenForAnonymity"] is False
    assert gap is not None
    assert gap["incomprehensionDelta"] == pytest.approx(0.3, abs=1e-4)
    assert gap["incomprehensionDeltaPct"] == pytest.approx(30.0, abs=1e-2)
    assert gap["negativeAffectDelta"] == pytest.approx(0.05, abs=1e-4)
