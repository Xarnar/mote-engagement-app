import { Room } from './room.interface';

export type CourseModality = 'online' | 'hybrid';
export type StudentModality = 'aula' | 'distancia' | 'no_especificado';
export type SegmentType = 'exposicion' | 'actividad' | 'discusion' | 'evaluacion';
export type SegmentStatus = 'pending' | 'active' | 'completed';
export type SegmentClassification =
  | 'sin_alertas'
  | 'atencion_sugerida'
  | 'datos_insuficientes';
export type NarrativeSource = 'llm' | 'template';
export type RiskLevel = 'insufficient' | 'low' | 'medium' | 'high';

export interface Course {
  _id: string;
  name: string;
  code: string;
  teacherId: string;
  modality: CourseModality;
  active: boolean;
  createdAt: string;
}

export interface CreateCourseDto {
  name: string;
  code?: string;
  modality: CourseModality;
  active?: boolean;
}

export interface BayesianPriorDimension {
  alpha: number;
  beta: number;
  successes: number;
  trials: number;
  meanRate: number;
}

export interface CourseHistorySegmentTypeStats {
  segmentCount: number;
  totalQuickResponses: number;
  incomprehensionCount: number;
  negativeAffectCount: number;
  incomprehensionRate: number | null;
  negativeAffectRate: number | null;
}

export interface CourseHistorySession {
  reportId: string;
  roomId: string;
  sessionNumber: number;
  generatedAt: string;
  segmentCount: number;
  totalQuickResponses: number;
  incomprehensionCount: number;
  incomprehensionRate: number | null;
  negativeAffectCount: number;
  negativeAffectRate: number | null;
  teacherModifiedNextPlan: boolean | null;
}

export interface CourseHistory {
  courseId: string;
  courseName: string;
  courseCode: string;
  modality: CourseModality;
  closedSessionsCount: number;
  totals: {
    totalSegments: number;
    totalQuickResponses: number;
    incomprehensionCount: number;
    negativeAffectCount: number;
    incomprehensionRate: number | null;
    negativeAffectRate: number | null;
  };
  bayesianPrior: {
    comprehension: BayesianPriorDimension;
    affective: BayesianPriorDimension;
  };
  bySegmentType: Record<string, CourseHistorySegmentTypeStats>;
  sessions: CourseHistorySession[];
}

export interface SessionSegmentInput {
  order: number;
  title: string;
  type: SegmentType;
  plannedDurationMin: number;
  objective?: string;
  anticipatedDifficulty: boolean;
}

export interface SessionSegment extends SessionSegmentInput {
  _id?: string;
  objective: string;
  status: SegmentStatus;
  startedAt: string | null;
  endedAt: string | null;
  actualDurationMin: number | null;
}

export interface SessionPlan {
  _id: string;
  roomId: string;
  courseId: string;
  teacherId: string;
  segments: SessionSegment[];
  currentSegmentIndex: number;
  createdAt: string;
}

export interface CreateSessionPlanDto {
  courseId: string;
  roomId?: string;
  roomName?: string;
  name?: string;
  segments: SessionSegmentInput[];
}

export interface CreateSessionPlanResponse {
  room: Room;
  sessionPlan: SessionPlan;
}

export interface SegmentTransitionPayload {
  roomId?: string;
  roomCode?: string;
  segmentIndex?: number;
  token?: string;
}

export interface TriggerQuickPollPayload {
  roomId?: string;
  roomCode?: string;
  segmentIndex?: number;
  segmentTitle?: string;
  token?: string;
}

export interface SubmitQuickPollPayload {
  roomId?: string;
  roomCode?: string;
  segmentIndex: number;
  comprehension: 0 | 1;
  affective: 0 | 1;
  modality?: StudentModality;
  token?: string;
}

export interface EndSessionPayload {
  roomId?: string;
  roomCode?: string;
  token?: string;
}

export interface SegmentChangedEvent {
  roomId: string;
  roomCode: string;
  currentSegmentIndex: number;
  previousSegment: SessionSegment | null;
  currentSegment: SessionSegment | null;
  segments: SessionSegment[];
}

export interface OpenQuickPollEvent {
  roomId: string;
  segmentIndex: number;
  segmentTitle: string;
}

export interface QuickPollProgressEvent {
  roomId: string;
  segmentIndex: number;
  respondedCount: number;
  connectedCount: number;
  incomprehensionCount: number;
  negativeAffectCount: number;
  byModality: Record<StudentModality, number>;
}

export interface SessionEndedEvent {
  roomId: string;
  roomCode: string;
  status: false;
  endedAt: string;
  sessionNumber?: number;
  message?: string;
  reportSaved?: boolean;
  report?: SessionReport;
}

export interface CredibleInterval95 {
  lower: number;
  upper: number;
  lowerPct: number;
  upperPct: number;
  width: number;
  level: number;
}

export interface WilsonInterval95 {
  lower: number;
  upper: number;
  center: number;
  width: number;
  level: number;
  lowerPct?: number;
  upperPct?: number;
}

export interface BayesianDimensionEstimate {
  observedSuccesses: number;
  observedTrials: number;
  rawRate: number;
  rawPct: number;
  prior?: {
    alpha: number;
    beta: number;
    mean: number;
    effectiveWeight: number;
    source: string;
    historicalRate: number | null;
    historicalTrials: number;
    historicalSuccesses: number;
  };
  posterior?: {
    alpha: number;
    beta: number;
  };
  posteriorMean: number;
  posteriorMeanPct: number;
  credibleInterval95: CredibleInterval95;
  threshold: number;
  thresholdPct: number;
  probAboveThreshold: number;
  probAboveThresholdPct: number;
  wilsonInterval95?: WilsonInterval95;
}

export interface ModalityStats {
  quickResponsesCount: number;
  hiddenForAnonymity?: boolean;
  incomprehensionCount: number | null;
  incomprehensionRate: number | null;
  incomprehensionPct?: number | null;
  negativeAffectCount: number | null;
  negativeAffectRate: number | null;
  negativeAffectPct?: number | null;
  activitiesCount: number;
  uniqueParticipants: number;
}

export interface ModalityGap {
  incomprehensionDelta: number;
  incomprehensionDeltaPct?: number;
  negativeAffectDelta: number;
  negativeAffectDeltaPct?: number;
}

export interface SegmentSuggestion {
  code: string;
  condition?: string;
  text: string;
  dimension?: string;
  priority?: number;
}

export interface SegmentQuickResponsesRaw {
  total: number;
  responseRate: number;
  incomprehensionCount: number;
  incomprehensionRate: number;
  negativeAffectCount: number;
  negativeAffectRate: number;
}

export interface SegmentRawMetrics {
  segmentIndex: number;
  order?: number;
  title: string;
  type: SegmentType | string;
  plannedDurationMin: number | null;
  actualDurationMin: number | null;
  objective?: string;
  anticipatedDifficulty: boolean;
  status?: SegmentStatus | string;
  startedAt?: string | null;
  endedAt?: string | null;
  connectedCount: number;
  quickResponses: SegmentQuickResponsesRaw;
  modalityBreakdown?: Partial<Record<StudentModality, ModalityStats>>;
  activities?: {
    total: number;
    uniqueActiveUsers: number;
    byType: Record<string, number>;
    negativeEmotionsCount: number;
    positiveEmotionsCount: number;
  };
}

export interface SegmentAnalytics {
  source?: 'bayesian_service' | 'local_fallback' | string;
  classification?: SegmentClassification;
  classificationLabel?: string;
  alertDimensions?: string[];
  comprehensionAlert?: boolean;
  affectiveAlert?: boolean;
  riskLevel?: RiskLevel;
  posteriorIncomprehension?: number;
  posteriorNegativeAffect?: number;
  comprehension?: BayesianDimensionEstimate;
  affective?: BayesianDimensionEstimate;
  modalityBreakdown?: Partial<Record<StudentModality, ModalityStats>>;
  modalityGap?: ModalityGap | null;
  durationDeltaMin?: number | null;
  suggestions?: SegmentSuggestion[];
}

export interface SegmentAnalysisItem {
  segmentIndex: number;
  order?: number;
  title: string;
  type: SegmentType | string;
  status?: SegmentStatus | string;
  plannedDurationMin?: number | null;
  actualDurationMin?: number | null;
  durationDeltaMin?: number | null;
  anticipatedDifficulty?: boolean;
  classification?: SegmentClassification;
  suggestions?: SegmentSuggestion[];
  rawMetrics?: SegmentRawMetrics;
  analytics?: SegmentAnalytics;
}

export interface SessionReport {
  _id?: string;
  roomId: string;
  courseId: string | null;
  courseName?: string | null;
  courseCode?: string;
  courseModality?: CourseModality | null;
  sessionNumber: number;
  generatedAt: string;
  segmentsAnalysis: SegmentAnalysisItem[];
  narrativeText: string;
  narrativeSource: NarrativeSource;
  passedVerification: boolean;
  teacherModifiedNextPlan: boolean | null;
}

export interface SessionReportSummary {
  reportId: string;
  roomId: string;
  courseId: string;
  courseName: string;
  courseCode: string;
  courseModality: CourseModality | null;
  sessionNumber: number;
  generatedAt: string;
  segmentCount: number;
  totalQuickResponses: number;
  incomprehensionCount: number;
  incomprehensionRate: number | null;
  negativeAffectCount: number;
  negativeAffectRate: number | null;
  alertSegmentsCount: number;
  okSegmentsCount: number;
  insufficientSegmentsCount: number;
  overallStatus: SegmentClassification;
  narrativeSource: NarrativeSource;
  passedVerification: boolean;
  teacherModifiedNextPlan: boolean | null;
}

export interface UpdateSessionReportFeedbackDto {
  teacherModifiedNextPlan: boolean;
}

export const SEGMENT_TYPE_OPTIONS: { label: string; value: SegmentType }[] = [
  { label: 'Exposición', value: 'exposicion' },
  { label: 'Actividad', value: 'actividad' },
  { label: 'Discusión', value: 'discusion' },
  { label: 'Evaluación', value: 'evaluacion' },
];

export const COURSE_MODALITY_OPTIONS: { label: string; value: CourseModality }[] = [
  { label: 'En línea', value: 'online' },
  { label: 'Híbrido', value: 'hybrid' },
];

export function formatSegmentTypeLabel(type: string | undefined | null): string {
  switch ((type || '').toLowerCase()) {
    case 'exposicion':
      return 'Exposición';
    case 'actividad':
      return 'Actividad';
    case 'discusion':
      return 'Discusión';
    case 'evaluacion':
      return 'Evaluación';
    default:
      return type || 'Segmento';
  }
}

export function formatCourseModalityLabel(modality: string | undefined | null): string {
  switch ((modality || '').toLowerCase()) {
    case 'hybrid':
      return 'Híbrido';
    case 'online':
      return 'En línea';
    default:
      return modality || 'No especificado';
  }
}
