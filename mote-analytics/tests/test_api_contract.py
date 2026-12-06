"""Contract tests verifying exact REST compatibility with mote-backend."""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def _backend_payload_session_2() -> dict[str, Any]:
    """Exact payload structure produced by SessionReportService.finalizeAndSaveReport."""
    return {
        "roomId": "6753a1b2c3d4e5f6a7b8c9d0",
        "courseId": "6753a1b2c3d4e5f6a7b8c9d1",
        "sessionNumber": 2,
        "endedAt": "2026-12-06T15:30:00.000Z",
        "course": {
            "id": "6753a1b2c3d4e5f6a7b8c9d1",
            "name": "Algoritmos y Estructuras de Datos",
            "code": "ALG-201",
            "modality": "hybrid",
        },
        "connectedCount": 30,
        "courseHistory": {
            "courseId": "6753a1b2c3d4e5f6a7b8c9d1",
            "courseName": "Algoritmos y Estructuras de Datos",
            "courseCode": "ALG-201",
            "modality": "hybrid",
            "closedSessionsCount": 1,
            "totals": {
                "totalSegments": 3,
                "totalQuickResponses": 60,
                "incomprehensionCount": 9,
                "negativeAffectCount": 6,
                "incomprehensionRate": 0.15,
                "negativeAffectRate": 0.10,
            },
            "bayesianPrior": {
                "comprehension": {
                    "alpha": 10,
                    "beta": 52,
                    "successes": 9,
                    "trials": 60,
                    "meanRate": 0.1613,
                },
                "affective": {
                    "alpha": 7,
                    "beta": 55,
                    "successes": 6,
                    "trials": 60,
                    "meanRate": 0.1129,
                },
            },
            "bySegmentType": {},
            "sessions": [],
        },
        "segments": [
            {
                "segmentIndex": 0,
                "order": 0,
                "title": "Repaso de pilas y colas",
                "type": "exposicion",
                "plannedDurationMin": 15,
                "actualDurationMin": 22,
                "objective": "Comparar complejidad temporal",
                "anticipatedDifficulty": False,
                "status": "completed",
                "startedAt": "2026-12-06T14:00:00.000Z",
                "endedAt": "2026-12-06T14:22:00.000Z",
                "connectedCount": 30,
                "quickResponses": {
                    "total": 20,
                    "responseRate": 0.6667,
                    "incomprehensionCount": 12,
                    "incomprehensionRate": 0.6,
                    "negativeAffectCount": 3,
                    "negativeAffectRate": 0.15,
                },
                "modalityBreakdown": {
                    "aula": {
                        "quickResponsesCount": 3,
                        "incomprehensionCount": 2,
                        "incomprehensionRate": 0.6667,
                        "negativeAffectCount": 1,
                        "negativeAffectRate": 0.3333,
                        "activitiesCount": 5,
                        "uniqueParticipants": 3,
                    },
                    "distancia": {
                        "quickResponsesCount": 17,
                        "incomprehensionCount": 10,
                        "incomprehensionRate": 0.5882,
                        "negativeAffectCount": 2,
                        "negativeAffectRate": 0.1176,
                        "activitiesCount": 20,
                        "uniqueParticipants": 17,
                    },
                    "no_especificado": {
                        "quickResponsesCount": 0,
                        "incomprehensionCount": 0,
                        "incomprehensionRate": 0,
                        "negativeAffectCount": 0,
                        "negativeAffectRate": 0,
                        "activitiesCount": 0,
                        "uniqueParticipants": 0,
                    },
                },
                "activities": {
                    "total": 25,
                    "uniqueActiveUsers": 20,
                    "byType": {"emotion": 15, "comment": 10},
                    "negativeEmotionsCount": 4,
                    "positiveEmotionsCount": 11,
                },
            },
            {
                "segmentIndex": 1,
                "order": 1,
                "title": "Quiz rápido de complejidad",
                "type": "evaluacion",
                "plannedDurationMin": 10,
                "actualDurationMin": 10,
                "objective": "Evaluar notación Big-O",
                "anticipatedDifficulty": True,
                "status": "completed",
                "connectedCount": 30,
                "quickResponses": {
                    "total": 18,
                    "responseRate": 0.6,
                    "incomprehensionCount": 2,
                    "incomprehensionRate": 0.1111,
                    "negativeAffectCount": 12,
                    "negativeAffectRate": 0.6667,
                },
                "modalityBreakdown": {
                    "aula": {
                        "quickResponsesCount": 8,
                        "incomprehensionCount": 1,
                        "negativeAffectCount": 5,
                    },
                    "distancia": {
                        "quickResponsesCount": 10,
                        "incomprehensionCount": 1,
                        "negativeAffectCount": 7,
                    },
                    "no_especificado": {"quickResponsesCount": 0},
                },
                "activities": {"total": 10, "uniqueActiveUsers": 10, "byType": {}},
            },
            {
                "segmentIndex": 2,
                "order": 2,
                "title": "Cierre y preguntas",
                "type": "discusion",
                "plannedDurationMin": 5,
                "actualDurationMin": 5,
                "anticipatedDifficulty": False,
                "status": "completed",
                "connectedCount": 30,
                "quickResponses": {
                    "total": 3,
                    "responseRate": 0.1,
                    "incomprehensionCount": 0,
                    "incomprehensionRate": 0,
                    "negativeAffectCount": 0,
                    "negativeAffectRate": 0,
                },
                "modalityBreakdown": {
                    "aula": {"quickResponsesCount": 2},
                    "distancia": {"quickResponsesCount": 1},
                    "no_especificado": {"quickResponsesCount": 0},
                },
                "activities": {"total": 1, "uniqueActiveUsers": 1, "byType": {}},
            },
        ],
    }


def test_health_endpoint() -> None:
    app = create_app(Settings(llm_provider="gemini", gemini_api_key=""))
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["service"] == "mote-analytics"
    assert body["llmProvider"] == "gemini"
    assert body["llmConfigured"] is False
    assert body["model"] == "gemini-3.5-flash-lite"


def test_analyze_session_matches_mote_backend_contract_and_history_extraction() -> None:
    app = create_app(Settings(llm_provider="gemini", gemini_api_key=""))
    client = TestClient(app)

    res = client.post("/api/v1/analyze-session", json=_backend_payload_session_2())
    assert res.status_code == 200
    data = res.json()

    # Exact top-level keys consumed by mote-backend invokeAnalyticsService
    assert isinstance(data["segmentsAnalysis"], list)
    assert len(data["segmentsAnalysis"]) == 3
    assert isinstance(data["narrativeText"], str) and len(data["narrativeText"]) > 50
    assert data["narrativeSource"] == "template"
    assert data["passedVerification"] is True

    # Segment 0: over duration + unanticipated incomprehension alert + aula hidden
    seg0 = data["segmentsAnalysis"][0]
    assert seg0["classification"] == "atencion_sugerida"
    assert seg0["analytics"]["source"] == "bayesian_service"
    assert seg0["analytics"]["comprehension"]["prior"]["source"] == "empirical_course_history"
    assert seg0["analytics"]["comprehension"]["prior"]["effectiveWeight"] == 20.0
    assert seg0["analytics"]["modalityBreakdown"]["aula"]["hiddenForAnonymity"] is True
    assert seg0["analytics"]["modalityBreakdown"]["aula"]["incomprehensionRate"] is None
    assert seg0["rawMetrics"]["modalityBreakdown"]["aula"]["hiddenForAnonymity"] is True
    assert seg0["rawMetrics"]["modalityBreakdown"]["aula"]["incomprehensionRate"] is None
    assert seg0["analytics"]["modalityBreakdown"]["distancia"]["hiddenForAnonymity"] is False
    assert seg0["analytics"]["modalityGap"] is None
    assert {s["code"] for s in seg0["suggestions"]} == {
        "DURATION_EXCEEDED_WITH_INCOMPREHENSION",
        "UNANTICIPATED_INCOMPREHENSION",
    }

    # Verify CourseService.getCourseHistory compatibility: rawMetrics.quickResponses intact
    assert seg0["rawMetrics"]["type"] == "exposicion"
    assert seg0["rawMetrics"]["quickResponses"]["total"] == 20
    assert seg0["rawMetrics"]["quickResponses"]["incomprehensionCount"] == 12
    assert seg0["rawMetrics"]["quickResponses"]["negativeAffectCount"] == 3

    # Segment 1: evaluation + negative affect alert + both modalities visible (n >= 5)
    seg1 = data["segmentsAnalysis"][1]
    assert seg1["classification"] == "atencion_sugerida"
    assert seg1["analytics"]["affectiveAlert"] is True
    assert seg1["analytics"]["modalityBreakdown"]["aula"]["hiddenForAnonymity"] is False
    assert seg1["analytics"]["modalityBreakdown"]["distancia"]["hiddenForAnonymity"] is False
    assert seg1["analytics"]["modalityGap"] is not None
    assert [s["code"] for s in seg1["suggestions"]] == ["NEGATIVE_AFFECT_IN_EVALUATION"]

    # Segment 2: n=3 < 5 -> datos_insuficientes
    seg2 = data["segmentsAnalysis"][2]
    assert seg2["classification"] == "datos_insuficientes"
    assert [s["code"] for s in seg2["suggestions"]] == ["INSUFFICIENT_DATA"]


def test_analyze_session_first_session_and_zero_responses() -> None:
    app = create_app(Settings(llm_provider="template"))
    client = TestClient(app)

    payload = {
        "roomId": "6753a1b2c3d4e5f6a7b8c9d9",
        "courseId": None,
        "sessionNumber": 1,
        "connectedCount": 12,
        "courseHistory": None,
        "extraBackendField": "should-be-ignored",
        "segments": [
            {
                "segmentIndex": 0,
                "title": "Introducción",
                "type": "exposicion",
                "plannedDurationMin": 15,
                "actualDurationMin": None,
                "anticipatedDifficulty": False,
                "connectedCount": 12,
                "quickResponses": {
                    "total": 0,
                    "responseRate": 0,
                    "incomprehensionCount": 0,
                    "incomprehensionRate": 0,
                    "negativeAffectCount": 0,
                    "negativeAffectRate": 0,
                },
            }
        ],
    }
    res = client.post("/api/v1/analyze-session", json=payload)
    assert res.status_code == 200
    body = res.json()
    seg0 = body["segmentsAnalysis"][0]
    assert seg0["classification"] == "datos_insuficientes"
    assert seg0["analytics"]["comprehension"]["prior"]["alpha"] == 1.0
    assert seg0["analytics"]["comprehension"]["prior"]["beta"] == 1.0
    assert body["narrativeSource"] == "template"
    assert body["passedVerification"] is True


def test_analyze_session_api_rejects_hallucinated_llm_and_falls_back_to_template() -> None:
    async def bad_llm(_payload: dict[str, Any], _cfg: Settings) -> str:
        return "Sesión 2 completada con 97.4 % de satisfacción y 512 respuestas."

    app = create_app(
        Settings(llm_provider="gemini", gemini_api_key="test-key-123"),
        llm_caller=bad_llm,
    )
    client = TestClient(app)
    res = client.post("/api/v1/analyze-session", json=_backend_payload_session_2())
    assert res.status_code == 200
    body = res.json()
    assert body["narrativeSource"] == "template"
    assert body["passedVerification"] is True
    assert body["metadata"]["llmAttempted"] is True
    assert body["metadata"]["llmVerificationPassed"] is False
    assert "97.4" not in body["narrativeText"]
