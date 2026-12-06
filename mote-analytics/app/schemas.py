"""Pydantic v2 schemas matching the REST contract with mote-backend."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class ModalityStatsInput(BaseModel):
    model_config = ConfigDict(extra="allow")

    quickResponsesCount: int = Field(default=0, ge=0)
    incomprehensionCount: int = Field(default=0, ge=0)
    incomprehensionRate: float = 0.0
    negativeAffectCount: int = Field(default=0, ge=0)
    negativeAffectRate: float = 0.0
    activitiesCount: int = Field(default=0, ge=0)
    uniqueParticipants: int = Field(default=0, ge=0)


class QuickResponsesInput(BaseModel):
    model_config = ConfigDict(extra="allow")

    total: int = Field(default=0, ge=0)
    responseRate: float = 0.0
    incomprehensionCount: int = Field(default=0, ge=0)
    incomprehensionRate: float = 0.0
    negativeAffectCount: int = Field(default=0, ge=0)
    negativeAffectRate: float = 0.0


class ActivitiesInput(BaseModel):
    model_config = ConfigDict(extra="allow")

    total: int = Field(default=0, ge=0)
    uniqueActiveUsers: int = Field(default=0, ge=0)
    byType: dict[str, int] = Field(default_factory=dict)
    negativeEmotionsCount: int = Field(default=0, ge=0)
    positiveEmotionsCount: int = Field(default=0, ge=0)


class SegmentInput(BaseModel):
    model_config = ConfigDict(extra="allow")

    segmentIndex: int = Field(ge=0)
    order: int | None = None
    title: str = "Segmento sin título"
    type: str = "exposicion"
    plannedDurationMin: float | None = None
    actualDurationMin: float | None = None
    objective: str = ""
    anticipatedDifficulty: bool = False
    status: str = "completed"
    startedAt: Any = None
    endedAt: Any = None
    connectedCount: int = Field(default=0, ge=0)
    quickResponses: QuickResponsesInput = Field(default_factory=QuickResponsesInput)
    modalityBreakdown: dict[str, ModalityStatsInput] = Field(default_factory=dict)
    activities: ActivitiesInput = Field(default_factory=ActivitiesInput)


class PriorDimensionInput(BaseModel):
    model_config = ConfigDict(extra="allow")

    alpha: float | None = None
    beta: float | None = None
    successes: int | None = None
    trials: int | None = None
    meanRate: float | None = None


class BayesianPriorInput(BaseModel):
    model_config = ConfigDict(extra="allow")

    comprehension: PriorDimensionInput | None = None
    affective: PriorDimensionInput | None = None


class CourseHistoryTotalsInput(BaseModel):
    model_config = ConfigDict(extra="allow")

    totalSegments: int = 0
    totalQuickResponses: int = 0
    incomprehensionCount: int = 0
    negativeAffectCount: int = 0
    incomprehensionRate: float | None = None
    negativeAffectRate: float | None = None


class CourseHistoryInput(BaseModel):
    model_config = ConfigDict(extra="allow")

    courseId: Any = None
    courseName: str | None = None
    courseCode: str | None = None
    modality: str | None = None
    closedSessionsCount: int = Field(default=0, ge=0)
    totals: CourseHistoryTotalsInput | None = None
    bayesianPrior: BayesianPriorInput | None = None
    bySegmentType: dict[str, Any] = Field(default_factory=dict)
    sessions: list[dict[str, Any]] = Field(default_factory=list)


class CourseInfoInput(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str | None = None
    name: str | None = None
    code: str = ""
    modality: str | None = None


class AnalyzeSessionRequest(BaseModel):
    """Exact payload sent by mote-backend SessionReportService.finalizeAndSaveReport."""

    model_config = ConfigDict(extra="allow")

    roomId: str | None = None
    courseId: str | None = None
    course: CourseInfoInput | None = None
    sessionNumber: int = Field(default=1, ge=1)
    endedAt: Any = None
    connectedCount: int = Field(default=0, ge=0)
    courseHistory: CourseHistoryInput | None = None
    segments: list[SegmentInput] = Field(default_factory=list)


class AnalyzeSessionResponse(BaseModel):
    """Exact response consumed by mote-backend SessionReportService.invokeAnalyticsService."""

    segmentsAnalysis: list[dict[str, Any]]
    narrativeText: str
    narrativeSource: Literal["llm", "template"]
    passedVerification: bool
    metadata: dict[str, Any] = Field(default_factory=dict)


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    version: str
    llmProvider: str
    llmConfigured: bool
    model: str
