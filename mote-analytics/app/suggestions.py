"""Layer 3 — Closed deterministic catalog of planning suggestions (Sección 4.1)."""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass
from typing import Any

from app.classifier import ClassificationResult


@dataclass(frozen=True)
class SuggestionRule:
    """Immutable closed-catalog suggestion entry."""

    code: str
    condition: str
    text: str
    dimension: str
    priority: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "condition": self.condition,
            "text": self.text,
            "dimension": self.dimension,
            "priority": self.priority,
        }


# Closed catalog aligned verbatim with Sección 4.1 of MoTE2_modulo_ciencia_de_datos_v2.docx.
SUGGESTIONS_CATALOG: dict[str, SuggestionRule] = {
    "DURATION_EXCEEDED_WITH_INCOMPREHENSION": SuggestionRule(
        code="DURATION_EXCEEDED_WITH_INCOMPREHENSION",
        condition=(
            "Duración real mayor que la prevista y estado «atención sugerida» "
            "por incomprensión"
        ),
        text="Considerar dividir el segmento o reducir su contenido.",
        dimension="comprehension",
        priority=1,
    ),
    "UNANTICIPATED_INCOMPREHENSION": SuggestionRule(
        code="UNANTICIPATED_INCOMPREHENSION",
        condition="«Atención sugerida» por incomprensión sin dificultad anticipada",
        text=(
            "Anticipar la dificultad en la próxima planificación y añadir una "
            "verificación de comprensión."
        ),
        dimension="comprehension",
        priority=2,
    ),
    "NEGATIVE_AFFECT_IN_EVALUATION": SuggestionRule(
        code="NEGATIVE_AFFECT_IN_EVALUATION",
        condition="Estado afectivo negativo en un segmento de evaluación",
        text="Revisar la carga o el formato de la evaluación.",
        dimension="affective",
        priority=3,
    ),
    "ANTICIPATED_DIFFICULTY_NO_ALERTS": SuggestionRule(
        code="ANTICIPATED_DIFFICULTY_NO_ALERTS",
        condition="Dificultad anticipada y estado «sin alertas»",
        text="Mantener la estrategia utilizada en ese segmento.",
        dimension="pedagogical",
        priority=4,
    ),
    "INSUFFICIENT_DATA": SuggestionRule(
        code="INSUFFICIENT_DATA",
        condition="«Datos insuficientes»",
        text=(
            "Recordar la consulta rápida al cierre del segmento para aumentar "
            "la participación."
        ),
        dimension="participation",
        priority=5,
    ),
}


def _normalize_segment_type(segment_type: str | None) -> str:
    if not segment_type:
        return ""
    decomposed = unicodedata.normalize("NFKD", str(segment_type).strip().lower())
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def evaluate_suggestions(
    *,
    classification: ClassificationResult,
    segment_type: str | None,
    planned_duration_min: float | None,
    actual_duration_min: float | None,
    anticipated_difficulty: bool,
) -> list[dict[str, Any]]:
    """Apply the 5 closed deterministic rules from Sección 4.1 to one segment."""
    triggered: list[SuggestionRule] = []

    if classification.state == "datos_insuficientes":
        triggered.append(SUGGESTIONS_CATALOG["INSUFFICIENT_DATA"])
        return [rule.to_dict() for rule in triggered]

    duration_exceeded = (
        planned_duration_min is not None
        and actual_duration_min is not None
        and planned_duration_min > 0
        and actual_duration_min > planned_duration_min
    )

    if classification.state == "atencion_sugerida" and classification.comprehension_alert:
        if duration_exceeded:
            triggered.append(SUGGESTIONS_CATALOG["DURATION_EXCEEDED_WITH_INCOMPREHENSION"])
        if not anticipated_difficulty:
            triggered.append(SUGGESTIONS_CATALOG["UNANTICIPATED_INCOMPREHENSION"])

    normalized_type = _normalize_segment_type(segment_type)
    if (
        normalized_type == "evaluacion"
        and classification.state == "atencion_sugerida"
        and classification.affective_alert
    ):
        triggered.append(SUGGESTIONS_CATALOG["NEGATIVE_AFFECT_IN_EVALUATION"])

    if anticipated_difficulty and classification.state == "sin_alertas":
        triggered.append(SUGGESTIONS_CATALOG["ANTICIPATED_DIFFICULTY_NO_ALERTS"])

    triggered.sort(key=lambda r: r.priority)
    return [rule.to_dict() for rule in triggered]
