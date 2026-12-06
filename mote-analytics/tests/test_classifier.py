"""Unit tests for Layer 2: exact MoTE-2 segment classification states."""

from __future__ import annotations

from app.classifier import classify_segment


def test_classify_datos_insuficientes_when_below_n_min() -> None:
    for n in (0, 1, 4):
        result = classify_segment(
            n_responses=n,
            prob_incomprehension_above_threshold=0.99,
            prob_negative_affect_above_threshold=0.99,
            min_responses=5,
            probability_threshold=0.70,
        )
        assert result.state == "datos_insuficientes"
        assert result.comprehension_alert is False
        assert result.affective_alert is False
        assert result.alert_dimensions == ()
        assert result.risk_level == "insufficient"


def test_classify_atencion_sugerida_comprehension_boundary() -> None:
    result = classify_segment(
        n_responses=5,
        prob_incomprehension_above_threshold=0.70,
        prob_negative_affect_above_threshold=0.10,
    )
    assert result.state == "atencion_sugerida"
    assert result.comprehension_alert is True
    assert result.affective_alert is False
    assert result.alert_dimensions == ("comprehension",)
    assert result.risk_level == "high"


def test_classify_atencion_sugerida_affective_only() -> None:
    result = classify_segment(
        n_responses=12,
        prob_incomprehension_above_threshold=0.20,
        prob_negative_affect_above_threshold=0.82,
    )
    assert result.state == "atencion_sugerida"
    assert result.comprehension_alert is False
    assert result.affective_alert is True
    assert result.alert_dimensions == ("affective",)


def test_classify_atencion_sugerida_both_dimensions() -> None:
    result = classify_segment(
        n_responses=25,
        prob_incomprehension_above_threshold=0.91,
        prob_negative_affect_above_threshold=0.74,
    )
    assert result.state == "atencion_sugerida"
    assert result.alert_dimensions == ("comprehension", "affective")


def test_classify_sin_alertas_below_threshold() -> None:
    result = classify_segment(
        n_responses=15,
        prob_incomprehension_above_threshold=0.6999,
        prob_negative_affect_above_threshold=0.15,
        posterior_incomprehension=0.22,
        posterior_negative_affect=0.10,
    )
    assert result.state == "sin_alertas"
    assert result.alert_dimensions == ()
    assert result.risk_level == "low"

    medium = classify_segment(
        n_responses=15,
        prob_incomprehension_above_threshold=0.55,
        prob_negative_affect_above_threshold=0.10,
        posterior_incomprehension=0.26,
        posterior_negative_affect=0.10,
    )
    assert medium.state == "sin_alertas"
    assert medium.risk_level == "medium"
