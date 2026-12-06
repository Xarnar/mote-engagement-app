"""Layer 2 — Calibrated segment classification rule."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

SegmentState = Literal["datos_insuficientes", "atencion_sugerida", "sin_alertas"]
RiskLevel = Literal["insufficient", "high", "medium", "low"]

CLASSIFICATION_LABELS: dict[SegmentState, str] = {
    "datos_insuficientes": "Datos insuficientes",
    "atencion_sugerida": "Atención sugerida",
    "sin_alertas": "Sin alertas",
}


@dataclass(frozen=True)
class ClassificationResult:
    """Output of Layer 2 classification for one segment."""

    state: SegmentState
    label: str
    comprehension_alert: bool
    affective_alert: bool
    alert_dimensions: tuple[str, ...]
    risk_level: RiskLevel
    min_responses: int
    probability_threshold: float

    def to_dict(self) -> dict[str, object]:
        return {
            "state": self.state,
            "label": self.label,
            "comprehensionAlert": self.comprehension_alert,
            "affectiveAlert": self.affective_alert,
            "alertDimensions": list(self.alert_dimensions),
            "riskLevel": self.risk_level,
            "minResponses": self.min_responses,
            "probabilityThreshold": round(self.probability_threshold, 4),
        }


def classify_segment(
    n_responses: int,
    prob_incomprehension_above_threshold: float,
    prob_negative_affect_above_threshold: float,
    *,
    min_responses: int = 5,
    probability_threshold: float = 0.70,
    posterior_incomprehension: float | None = None,
    posterior_negative_affect: float | None = None,
    alert_threshold: float = 0.25,
) -> ClassificationResult:
    """Classify a session segment into one of the three exact MoTE-2 states.

    - 'datos_insuficientes': n_responses < min_responses (default 5).
    - 'atencion_sugerida': P(p > tau | data) >= probability_threshold (default 0.70)
      in comprehension (incomprehension) or affective (negative affect).
    - 'sin_alertas': otherwise.
    """
    if n_responses < min_responses:
        return ClassificationResult(
            state="datos_insuficientes",
            label=CLASSIFICATION_LABELS["datos_insuficientes"],
            comprehension_alert=False,
            affective_alert=False,
            alert_dimensions=(),
            risk_level="insufficient",
            min_responses=min_responses,
            probability_threshold=probability_threshold,
        )

    comp_alert = prob_incomprehension_above_threshold >= probability_threshold
    aff_alert = prob_negative_affect_above_threshold >= probability_threshold

    dims: list[str] = []
    if comp_alert:
        dims.append("comprehension")
    if aff_alert:
        dims.append("affective")

    if dims:
        return ClassificationResult(
            state="atencion_sugerida",
            label=CLASSIFICATION_LABELS["atencion_sugerida"],
            comprehension_alert=comp_alert,
            affective_alert=aff_alert,
            alert_dimensions=tuple(dims),
            risk_level="high",
            min_responses=min_responses,
            probability_threshold=probability_threshold,
        )

    is_medium = (
        (posterior_incomprehension is not None and posterior_incomprehension >= alert_threshold)
        or (posterior_negative_affect is not None and posterior_negative_affect >= alert_threshold)
    )
    return ClassificationResult(
        state="sin_alertas",
        label=CLASSIFICATION_LABELS["sin_alertas"],
        comprehension_alert=False,
        affective_alert=False,
        alert_dimensions=(),
        risk_level="medium" if is_medium else "low",
        min_responses=min_responses,
        probability_threshold=probability_threshold,
    )
