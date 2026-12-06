"""Unit tests for Layer 3: closed deterministic catalog of suggestions (Sección 4.1)."""

from __future__ import annotations

from app.classifier import classify_segment
from app.suggestions import SUGGESTIONS_CATALOG, evaluate_suggestions


def _catalog_texts() -> set[str]:
    return {rule.text for rule in SUGGESTIONS_CATALOG.values()}


def test_rule_1_duration_exceeded_with_incomprehension_alert() -> None:
    cls = classify_segment(15, 0.85, 0.10)
    sugs = evaluate_suggestions(
        classification=cls,
        segment_type="exposicion",
        planned_duration_min=15,
        actual_duration_min=23,
        anticipated_difficulty=True,
    )
    codes = [s["code"] for s in sugs]
    assert codes == ["DURATION_EXCEEDED_WITH_INCOMPREHENSION"]
    assert sugs[0]["text"] in _catalog_texts()


def test_rule_1_and_2_combine_when_unanticipated_and_over_duration() -> None:
    cls = classify_segment(20, 0.90, 0.10)
    sugs = evaluate_suggestions(
        classification=cls,
        segment_type="actividad",
        planned_duration_min=20,
        actual_duration_min=32,
        anticipated_difficulty=False,
    )
    codes = [s["code"] for s in sugs]
    assert codes == [
        "DURATION_EXCEEDED_WITH_INCOMPREHENSION",
        "UNANTICIPATED_INCOMPREHENSION",
    ]
    assert all(s["text"] in _catalog_texts() for s in sugs)


def test_rule_2_unanticipated_incomprehension_within_time() -> None:
    cls = classify_segment(20, 0.78, 0.05)
    sugs = evaluate_suggestions(
        classification=cls,
        segment_type="discusion",
        planned_duration_min=15,
        actual_duration_min=14,
        anticipated_difficulty=False,
    )
    assert [s["code"] for s in sugs] == ["UNANTICIPATED_INCOMPREHENSION"]


def test_rule_3_anticipated_difficulty_with_sin_alertas() -> None:
    cls = classify_segment(25, 0.12, 0.08)
    sugs = evaluate_suggestions(
        classification=cls,
        segment_type="actividad",
        planned_duration_min=20,
        actual_duration_min=20,
        anticipated_difficulty=True,
    )
    assert [s["code"] for s in sugs] == ["ANTICIPATED_DIFFICULTY_NO_ALERTS"]
    assert sugs[0]["text"] == "Mantener la estrategia utilizada en ese segmento."


def test_rule_4_negative_affect_in_evaluation_including_accented_type() -> None:
    cls = classify_segment(18, 0.15, 0.88)
    sugs = evaluate_suggestions(
        classification=cls,
        segment_type="evaluación",
        planned_duration_min=20,
        actual_duration_min=25,
        anticipated_difficulty=False,
    )
    # Affective-only alert triggers Rule 4, NOT Rule 1/2 (which are for incomprehension)
    assert [s["code"] for s in sugs] == ["NEGATIVE_AFFECT_IN_EVALUATION"]

    # Non-evaluation segment should not trigger Rule 4
    sugs_expo = evaluate_suggestions(
        classification=cls,
        segment_type="exposicion",
        planned_duration_min=20,
        actual_duration_min=20,
        anticipated_difficulty=False,
    )
    assert sugs_expo == []


def test_rule_5_insufficient_data_overrides_other_rules() -> None:
    cls = classify_segment(3, 0.99, 0.99)
    sugs = evaluate_suggestions(
        classification=cls,
        segment_type="evaluacion",
        planned_duration_min=10,
        actual_duration_min=25,
        anticipated_difficulty=True,
    )
    assert [s["code"] for s in sugs] == ["INSUFFICIENT_DATA"]


def test_sin_alertas_without_anticipated_difficulty_returns_empty() -> None:
    cls = classify_segment(30, 0.10, 0.05)
    sugs = evaluate_suggestions(
        classification=cls,
        segment_type="exposicion",
        planned_duration_min=15,
        actual_duration_min=15,
        anticipated_difficulty=False,
    )
    assert sugs == []
