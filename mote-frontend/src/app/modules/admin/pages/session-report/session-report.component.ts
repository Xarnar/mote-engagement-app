import { CommonModule, DOCUMENT } from '@angular/common';
import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Chart, ChartConfiguration, Plugin } from 'chart.js/auto';
import { catchError, map, of, switchMap } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { ProgressSpinnerModule } from 'primeng/progressspinner';
import { RippleModule } from 'primeng/ripple';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import {
  ModalityGap,
  ModalityStats,
  SegmentAnalysisItem,
  SegmentClassification,
  SegmentSuggestion,
  SessionReport,
  formatSegmentTypeLabel,
} from 'src/app/interfaces/mote2.interface';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';

export type TagSeverity =
  | 'success'
  | 'secondary'
  | 'info'
  | 'warning'
  | 'danger'
  | 'contrast';

export interface DimensionView {
  posteriorMeanPct: number;
  ciLowerPct: number | null;
  ciUpperPct: number | null;
  rawCount: number;
  rawTotal: number;
  rawPct: number;
  probAboveThresholdPct: number | null;
  thresholdPct: number;
  hasAlert: boolean;
}

export interface ModalityRowView {
  key: 'aula' | 'distancia' | 'no_especificado';
  label: string;
  quickResponsesCount: number;
  hiddenForAnonymity: boolean;
  incomprehensionCount: number | null;
  incomprehensionPct: number | null;
  negativeAffectCount: number | null;
  negativeAffectPct: number | null;
  activitiesCount: number;
}

export interface NormalizedSegmentReport {
  segmentIndex: number;
  displayOrder: number;
  title: string;
  typeLabel: string;
  objective: string;
  classification: SegmentClassification;
  classificationLabel: string;
  classificationSeverity: TagSeverity;
  plannedDurationMin: number | null;
  actualDurationMin: number | null;
  durationDeltaMin: number | null;
  respondedCount: number;
  connectedCount: number;
  responseRatePct: number | null;
  comprehension: DimensionView;
  affective: DimensionView;
  anticipatedDifficulty: boolean;
  observedDifficultyLabel: string;
  difficultyMatchLabel: string;
  difficultyMatchSeverity: TagSeverity;
  aula: ModalityRowView;
  distancia: ModalityRowView;
  noEspecificado: ModalityRowView;
  hasAnyModalityActivity: boolean;
  modalityGap: {
    incomprehensionDeltaPct: number;
    negativeAffectDeltaPct: number;
  } | null;
  suggestions: SegmentSuggestion[];
  activitiesTotal: number;
  source: string;
}

export interface NarrativeSegmentBlock {
  heading: string;
  body: string;
  raw: string;
  statusHint: SegmentClassification | null;
}

export interface StructuredNarrative {
  overviewParagraphs: string[];
  segmentItems: NarrativeSegmentBlock[];
  footnote: string | null;
  isEmpty: boolean;
}

const STANDALONE_SECTION_HEADER_RE =
  /^(?:panorama\s+general|resumen\s+(?:general|global|ejecutivo)|detalle\s+por\s+segmento|segmentos|nota\s+aclaratoria)\s*:?\s*$/i;
const FOOTNOTE_RE = /^nota(?:\s+(?:aclaratoria|final))?\s*:/i;
const BULLET_LINE_RE = /^[-•*]\s+(.+)$/;
const SEGMENT_HEADING_RE = /^(Segmento\s+(\d+)\s*\([^)]+\))\s*[:.]\s*(.*)$/i;
const GENERIC_HEADING_RE = /^([^:]{3,90}):\s+(.+)$/;

function detectStatusHint(
  content: string,
  segmentNumber: number | null,
  segments: NormalizedSegmentReport[]
): SegmentClassification | null {
  if (segmentNumber !== null && segmentNumber >= 1) {
    const matched = segments.find((s) => s.displayOrder === segmentNumber);
    if (matched) {
      return matched.classification;
    }
  }
  if (/atenci[oó]n\s+sugerida/i.test(content)) {
    return 'atencion_sugerida';
  }
  if (/datos\s+insuficientes/i.test(content)) {
    return 'datos_insuficientes';
  }
  if (/sin\s+alertas/i.test(content)) {
    return 'sin_alertas';
  }
  return null;
}

export function parseExecutiveNarrative(
  rawText: string | null | undefined,
  segments: NormalizedSegmentReport[] = []
): StructuredNarrative {
  const normalized = (rawText || '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return {
      overviewParagraphs: [],
      segmentItems: [],
      footnote: null,
      isEmpty: true,
    };
  }

  const overviewParagraphs: string[] = [];
  const segmentItems: NarrativeSegmentBlock[] = [];
  const footnoteLines: string[] = [];

  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  for (const line of lines) {
    if (STANDALONE_SECTION_HEADER_RE.test(line)) {
      continue;
    }

    if (FOOTNOTE_RE.test(line)) {
      footnoteLines.push(line);
      continue;
    }

    const bulletMatch = BULLET_LINE_RE.exec(line);
    if (bulletMatch) {
      const content = bulletMatch[1].trim();
      const segMatch = SEGMENT_HEADING_RE.exec(content);
      if (segMatch) {
        const segNum = Number.parseInt(segMatch[2], 10);
        segmentItems.push({
          heading: segMatch[1].trim(),
          body: segMatch[3].trim(),
          raw: content,
          statusHint: detectStatusHint(
            content,
            Number.isNaN(segNum) ? null : segNum,
            segments
          ),
        });
      } else {
        const genericMatch = GENERIC_HEADING_RE.exec(content);
        if (genericMatch) {
          segmentItems.push({
            heading: genericMatch[1].trim(),
            body: genericMatch[2].trim(),
            raw: content,
            statusHint: detectStatusHint(content, null, segments),
          });
        } else {
          segmentItems.push({
            heading: '',
            body: content,
            raw: content,
            statusHint: detectStatusHint(content, null, segments),
          });
        }
      }
      continue;
    }

    if (footnoteLines.length > 0) {
      footnoteLines.push(line);
    } else if (segmentItems.length > 0) {
      // Continuation line of the previous segment bullet
      const last = segmentItems[segmentItems.length - 1];
      last.body = last.body ? `${last.body} ${line}` : line;
      last.raw = `${last.raw} ${line}`;
    } else {
      overviewParagraphs.push(line);
    }
  }

  return {
    overviewParagraphs,
    segmentItems,
    footnote: footnoteLines.length > 0 ? footnoteLines.join(' ') : null,
    isEmpty:
      overviewParagraphs.length === 0 &&
      segmentItems.length === 0 &&
      footnoteLines.length === 0,
  };
}

const ANONYMITY_MIN_N = 5;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function toPct(rate: number | null | undefined): number {
  if (rate === null || rate === undefined || Number.isNaN(rate)) {
    return 0;
  }
  return round1(rate * 100);
}

function normalizeModalityRow(
  key: 'aula' | 'distancia' | 'no_especificado',
  label: string,
  stats: ModalityStats | undefined
): ModalityRowView {
  const n = Number(stats?.quickResponsesCount ?? 0) || 0;
  const activitiesCount = Number(stats?.activitiesCount ?? 0) || 0;
  const isRestricted = key === 'aula' || key === 'distancia';
  const hidden =
    Boolean(stats?.hiddenForAnonymity) ||
    (isRestricted && stats?.hiddenForAnonymity === undefined && n < ANONYMITY_MIN_N);

  if (hidden) {
    return {
      key,
      label,
      quickResponsesCount: n,
      hiddenForAnonymity: true,
      incomprehensionCount: null,
      incomprehensionPct: null,
      negativeAffectCount: null,
      negativeAffectPct: null,
      activitiesCount,
    };
  }

  const incompCount =
    stats?.incomprehensionCount !== null && stats?.incomprehensionCount !== undefined
      ? Number(stats.incomprehensionCount)
      : 0;
  const affCount =
    stats?.negativeAffectCount !== null && stats?.negativeAffectCount !== undefined
      ? Number(stats.negativeAffectCount)
      : 0;

  const incompPct =
    stats?.incomprehensionPct !== null && stats?.incomprehensionPct !== undefined
      ? round1(Number(stats.incomprehensionPct))
      : stats?.incomprehensionRate !== null && stats?.incomprehensionRate !== undefined
      ? toPct(Number(stats.incomprehensionRate))
      : n > 0
      ? round1((incompCount / n) * 100)
      : 0;

  const affPct =
    stats?.negativeAffectPct !== null && stats?.negativeAffectPct !== undefined
      ? round1(Number(stats.negativeAffectPct))
      : stats?.negativeAffectRate !== null && stats?.negativeAffectRate !== undefined
      ? toPct(Number(stats.negativeAffectRate))
      : n > 0
      ? round1((affCount / n) * 100)
      : 0;

  return {
    key,
    label,
    quickResponsesCount: n,
    hiddenForAnonymity: false,
    incomprehensionCount: incompCount,
    incomprehensionPct: incompPct,
    negativeAffectCount: affCount,
    negativeAffectPct: affPct,
    activitiesCount,
  };
}

export function normalizeSegmentAnalysis(
  item: SegmentAnalysisItem,
  fallbackIndex: number
): NormalizedSegmentReport {
  const raw = item.rawMetrics;
  const analytics = item.analytics;
  const qr = raw?.quickResponses;

  const segmentIndex = item.segmentIndex ?? fallbackIndex;
  const displayOrder = (item.order ?? raw?.order ?? segmentIndex) + 1;
  const title = item.title || raw?.title || `Segmento ${displayOrder}`;
  const typeLabel = formatSegmentTypeLabel(item.type || raw?.type);
  const objective = raw?.objective || '';

  const respondedCount = Number(
    qr?.total ?? analytics?.comprehension?.observedTrials ?? 0
  );
  const connectedCount = Number(raw?.connectedCount ?? 0);
  const responseRatePct =
    connectedCount > 0 ? round1((respondedCount / connectedCount) * 100) : null;

  const plannedDurationMin =
    item.plannedDurationMin !== undefined
      ? item.plannedDurationMin
      : raw?.plannedDurationMin ?? null;
  const actualDurationMin =
    item.actualDurationMin !== undefined
      ? item.actualDurationMin
      : raw?.actualDurationMin ?? null;
  const durationDeltaMin =
    analytics?.durationDeltaMin !== undefined && analytics?.durationDeltaMin !== null
      ? Number(analytics.durationDeltaMin)
      : item.durationDeltaMin !== undefined && item.durationDeltaMin !== null
      ? Number(item.durationDeltaMin)
      : plannedDurationMin !== null && actualDurationMin !== null
      ? Math.round((actualDurationMin - plannedDurationMin) * 100) / 100
      : null;

  const compRawCount = Number(
    analytics?.comprehension?.observedSuccesses ?? qr?.incomprehensionCount ?? 0
  );
  const compPosteriorMeanPct =
    analytics?.comprehension?.posteriorMeanPct !== undefined
      ? round1(Number(analytics.comprehension.posteriorMeanPct))
      : analytics?.posteriorIncomprehension !== undefined
      ? toPct(analytics.posteriorIncomprehension)
      : respondedCount > 0
      ? round1((compRawCount / respondedCount) * 100)
      : 0;

  const affRawCount = Number(
    analytics?.affective?.observedSuccesses ?? qr?.negativeAffectCount ?? 0
  );
  const affPosteriorMeanPct =
    analytics?.affective?.posteriorMeanPct !== undefined
      ? round1(Number(analytics.affective.posteriorMeanPct))
      : analytics?.posteriorNegativeAffect !== undefined
      ? toPct(analytics.posteriorNegativeAffect)
      : respondedCount > 0
      ? round1((affRawCount / respondedCount) * 100)
      : 0;

  let classification: SegmentClassification =
    analytics?.classification || item.classification || 'sin_alertas';
  if (!analytics?.classification && !item.classification) {
    if (respondedCount < ANONYMITY_MIN_N) {
      classification = 'datos_insuficientes';
    } else if (analytics?.riskLevel === 'high') {
      classification = 'atencion_sugerida';
    } else {
      classification = 'sin_alertas';
    }
  }

  const classificationLabel =
    classification === 'atencion_sugerida'
      ? 'Atención sugerida'
      : classification === 'datos_insuficientes'
      ? 'Datos insuficientes'
      : 'Sin alertas';

  const classificationSeverity: TagSeverity =
    classification === 'atencion_sugerida'
      ? 'danger'
      : classification === 'datos_insuficientes'
      ? 'secondary'
      : 'success';

  const compAlert = Boolean(analytics?.comprehensionAlert);
  const affAlert = Boolean(analytics?.affectiveAlert);

  const comprehension: DimensionView = {
    posteriorMeanPct: compPosteriorMeanPct,
    ciLowerPct:
      analytics?.comprehension?.credibleInterval95?.lowerPct !== undefined
        ? round1(Number(analytics.comprehension.credibleInterval95.lowerPct))
        : null,
    ciUpperPct:
      analytics?.comprehension?.credibleInterval95?.upperPct !== undefined
        ? round1(Number(analytics.comprehension.credibleInterval95.upperPct))
        : null,
    rawCount: compRawCount,
    rawTotal: respondedCount,
    rawPct:
      analytics?.comprehension?.rawPct !== undefined
        ? round1(Number(analytics.comprehension.rawPct))
        : respondedCount > 0
        ? round1((compRawCount / respondedCount) * 100)
        : 0,
    probAboveThresholdPct:
      analytics?.comprehension?.probAboveThresholdPct !== undefined
        ? round1(Number(analytics.comprehension.probAboveThresholdPct))
        : null,
    thresholdPct:
      analytics?.comprehension?.thresholdPct !== undefined
        ? round1(Number(analytics.comprehension.thresholdPct))
        : 25,
    hasAlert: compAlert,
  };

  const affective: DimensionView = {
    posteriorMeanPct: affPosteriorMeanPct,
    ciLowerPct:
      analytics?.affective?.credibleInterval95?.lowerPct !== undefined
        ? round1(Number(analytics.affective.credibleInterval95.lowerPct))
        : null,
    ciUpperPct:
      analytics?.affective?.credibleInterval95?.upperPct !== undefined
        ? round1(Number(analytics.affective.credibleInterval95.upperPct))
        : null,
    rawCount: affRawCount,
    rawTotal: respondedCount,
    rawPct:
      analytics?.affective?.rawPct !== undefined
        ? round1(Number(analytics.affective.rawPct))
        : respondedCount > 0
        ? round1((affRawCount / respondedCount) * 100)
        : 0,
    probAboveThresholdPct:
      analytics?.affective?.probAboveThresholdPct !== undefined
        ? round1(Number(analytics.affective.probAboveThresholdPct))
        : null,
    thresholdPct:
      analytics?.affective?.thresholdPct !== undefined
        ? round1(Number(analytics.affective.thresholdPct))
        : 25,
    hasAlert: affAlert,
  };

  const anticipatedDifficulty = Boolean(
    item.anticipatedDifficulty ?? raw?.anticipatedDifficulty ?? false
  );

  let observedDifficultyLabel = 'Sin alertas';
  if (classification === 'datos_insuficientes') {
    observedDifficultyLabel = 'Datos insuficientes';
  } else if (classification === 'atencion_sugerida') {
    if (compAlert && affAlert) {
      observedDifficultyLabel = 'Alta (incomprensión y afecto)';
    } else if (compAlert) {
      observedDifficultyLabel = 'Alta (incomprensión)';
    } else if (affAlert) {
      observedDifficultyLabel = 'Alta (afecto negativo)';
    } else {
      observedDifficultyLabel = 'Atención sugerida';
    }
  }

  let difficultyMatchLabel = 'Coincide (sin novedad)';
  let difficultyMatchSeverity: TagSeverity = 'info';
  if (classification === 'datos_insuficientes') {
    difficultyMatchLabel = 'Sin evidencia suficiente';
    difficultyMatchSeverity = 'secondary';
  } else if (anticipatedDifficulty && classification === 'atencion_sugerida') {
    difficultyMatchLabel = 'Anticipada y confirmada';
    difficultyMatchSeverity = 'warning';
  } else if (!anticipatedDifficulty && classification === 'atencion_sugerida') {
    difficultyMatchLabel = 'No anticipada';
    difficultyMatchSeverity = 'danger';
  } else if (anticipatedDifficulty && classification === 'sin_alertas') {
    difficultyMatchLabel = 'Anticipada y controlada';
    difficultyMatchSeverity = 'success';
  }

  const modSource = analytics?.modalityBreakdown || raw?.modalityBreakdown || {};
  const aula = normalizeModalityRow('aula', 'En aula', modSource.aula);
  const distancia = normalizeModalityRow('distancia', 'A distancia', modSource.distancia);
  const noEspecificado = normalizeModalityRow(
    'no_especificado',
    'No especificado',
    modSource.no_especificado
  );

  const hasAnyModalityActivity =
    aula.quickResponsesCount > 0 ||
    distancia.quickResponsesCount > 0 ||
    noEspecificado.quickResponsesCount > 0 ||
    Boolean(modSource.aula) ||
    Boolean(modSource.distancia);

  const rawGap: ModalityGap | null | undefined = analytics?.modalityGap;
  const modalityGap =
    rawGap &&
    !aula.hiddenForAnonymity &&
    !distancia.hiddenForAnonymity &&
    aula.quickResponsesCount >= ANONYMITY_MIN_N &&
    distancia.quickResponsesCount >= ANONYMITY_MIN_N
      ? {
          incomprehensionDeltaPct:
            rawGap.incomprehensionDeltaPct !== undefined
              ? round1(Number(rawGap.incomprehensionDeltaPct))
              : toPct(rawGap.incomprehensionDelta),
          negativeAffectDeltaPct:
            rawGap.negativeAffectDeltaPct !== undefined
              ? round1(Number(rawGap.negativeAffectDeltaPct))
              : toPct(rawGap.negativeAffectDelta),
        }
      : null;

  const suggestions: SegmentSuggestion[] = Array.isArray(analytics?.suggestions)
    ? analytics!.suggestions
    : Array.isArray(item.suggestions)
    ? item.suggestions
    : [];

  return {
    segmentIndex,
    displayOrder,
    title,
    typeLabel,
    objective,
    classification,
    classificationLabel,
    classificationSeverity,
    plannedDurationMin,
    actualDurationMin,
    durationDeltaMin,
    respondedCount,
    connectedCount,
    responseRatePct,
    comprehension,
    affective,
    anticipatedDifficulty,
    observedDifficultyLabel,
    difficultyMatchLabel,
    difficultyMatchSeverity,
    aula,
    distancia,
    noEspecificado,
    hasAnyModalityActivity,
    modalityGap,
    suggestions,
    activitiesTotal: Number(raw?.activities?.total ?? 0),
    source: analytics?.source || 'unknown',
  };
}

@Component({
  selector: 'app-session-report',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    ButtonModule,
    MessageModule,
    ProgressSpinnerModule,
    RippleModule,
    TableModule,
    TagModule,
    TooltipModule,
  ],
  templateUrl: './session-report.component.html',
  styleUrl: './session-report.component.scss',
})
export class SessionReportComponent implements OnInit, AfterViewInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly mote2Service = inject(Mote2SessionService);
  private readonly document = inject(DOCUMENT);

  private chartCanvasRef?: ElementRef<HTMLCanvasElement>;
  private chartInstance: Chart | null = null;
  private viewReady = false;
  private originalTitle = '';

  @ViewChild('uncertaintyChartCanvas')
  set uncertaintyChartCanvas(ref: ElementRef<HTMLCanvasElement> | undefined) {
    this.chartCanvasRef = ref;
    if (ref && this.viewReady && this.segments().length > 0) {
      this.renderChart();
    }
  }

  readonly roomId = signal<string>('');
  readonly report = signal<SessionReport | null>(null);
  readonly courseName = signal<string>('');
  readonly loading = signal<boolean>(true);
  readonly errorMessage = signal<string>('');
  readonly chartDimension = signal<'comprehension' | 'affective'>('comprehension');

  readonly savingFeedback = signal<boolean>(false);
  readonly feedbackMessage = signal<string>('');
  readonly feedbackError = signal<string>('');

  readonly segments = computed<NormalizedSegmentReport[]>(() => {
    const rep = this.report();
    if (!rep || !Array.isArray(rep.segmentsAnalysis)) {
      return [];
    }
    return rep.segmentsAnalysis.map((seg, idx) => normalizeSegmentAnalysis(seg, idx));
  });

  readonly summaryStats = computed(() => {
    const list = this.segments();
    const totalSegments = list.length;
    const totalResponses = list.reduce((acc, s) => acc + s.respondedCount, 0);
    const maxConnected = list.reduce((max, s) => Math.max(max, s.connectedCount), 0);
    const alertCount = list.filter((s) => s.classification === 'atencion_sugerida').length;
    const okCount = list.filter((s) => s.classification === 'sin_alertas').length;
    const insufficientCount = list.filter(
      (s) => s.classification === 'datos_insuficientes'
    ).length;
    const totalPlannedMin = list.reduce((acc, s) => acc + (s.plannedDurationMin ?? 0), 0);
    const totalActualMin = list.reduce((acc, s) => acc + (s.actualDurationMin ?? 0), 0);
    const hasActualDurations = list.some((s) => s.actualDurationMin !== null);
    return {
      totalSegments,
      totalResponses,
      maxConnected,
      alertCount,
      okCount,
      insufficientCount,
      totalPlannedMin: Math.round(totalPlannedMin * 10) / 10,
      totalActualMin: hasActualDurations ? Math.round(totalActualMin * 10) / 10 : null,
    };
  });

  readonly narrativeBadge = computed<{
    label: string;
    severity: TagSeverity;
    icon: string;
    tooltip: string;
  }>(() => {
    const rep = this.report();
    if (rep?.narrativeSource === 'llm' && rep?.passedVerification) {
      return {
        label: 'IA verificada',
        severity: 'success',
        icon: 'pi pi-verified',
        tooltip:
          'Resumen redactado por modelo de lenguaje a partir de agregados anónimos y validado por el verificador numérico estricto.',
      };
    }
    if (rep?.narrativeSource === 'llm') {
      return {
        label: 'IA (sin verificación)',
        severity: 'warning',
        icon: 'pi pi-info-circle',
        tooltip: 'Resumen redactado por IA pendiente de verificación numérica.',
      };
    }
    return {
      label: 'Plantilla determinista',
      severity: 'secondary',
      icon: 'pi pi-file-check',
      tooltip:
        'Resumen generado mediante plantilla determinista basada exactamente en las métricas estadísticas de la sesión.',
    };
  });

  readonly hasAnyFallback = computed(() =>
    this.segments().some((s) => s.source === 'local_fallback')
  );

  readonly structuredNarrative = computed<StructuredNarrative>(() =>
    parseExecutiveNarrative(this.report()?.narrativeText, this.segments())
  );

  readonly displayCourseName = computed<string>(() => {
    const rep = this.report();
    const explicit = (rep?.courseName || this.courseName() || '').trim();
    return explicit || 'Sin curso';
  });

  ngOnInit(): void {
    this.originalTitle = this.document?.title || '';

    const onBeforePrint = () => {
      this.chartInstance?.resize();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeprint', onBeforePrint);
    }

    this.destroyRef.onDestroy(() => {
      this.destroyChart();
      this.restoreDocumentTitle();
      if (typeof window !== 'undefined') {
        window.removeEventListener('beforeprint', onBeforePrint);
      }
    });

    this.route.paramMap
      .pipe(
        map((params) => (params.get('roomId') || '').trim()),
        switchMap((roomId) => {
          this.roomId.set(roomId);
          this.feedbackMessage.set('');
          this.feedbackError.set('');
          if (!roomId) {
            this.loading.set(false);
            this.errorMessage.set('No se especificó una sala válida para el informe.');
            this.report.set(null);
            return of(null);
          }
          this.loading.set(true);
          this.errorMessage.set('');
          return this.mote2Service.getSessionReportByRoom(roomId).pipe(
            catchError((err) => {
              const status = err?.status;
              if (status === 404) {
                this.errorMessage.set(
                  'Aún no existe un informe post-sesión guardado para esta sala.'
                );
              } else {
                this.errorMessage.set(
                  'No se pudo cargar el informe post-sesión. Verifica tu conexión e intenta nuevamente.'
                );
              }
              return of(null);
            })
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((loaded) => {
        this.loading.set(false);
        this.applyLoadedReport(loaded);
      });
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    if (this.segments().length > 0 && this.chartCanvasRef) {
      this.renderChart();
    }
  }

  reloadReport(): void {
    const id = this.roomId();
    if (!id) {
      return;
    }
    this.loading.set(true);
    this.errorMessage.set('');
    this.mote2Service
      .getSessionReportByRoom(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (loaded) => {
          this.loading.set(false);
          this.applyLoadedReport(loaded);
        },
        error: () => {
          this.loading.set(false);
          this.errorMessage.set(
            'No se pudo cargar el informe post-sesión. Intenta nuevamente.'
          );
        },
      });
  }

  private applyLoadedReport(loaded: SessionReport | null): void {
    this.report.set(loaded);
    if (!loaded) {
      this.courseName.set('');
      this.restoreDocumentTitle();
      this.destroyChart();
      return;
    }

    const directName = (loaded.courseName || '').trim();
    if (directName) {
      this.courseName.set(directName);
      this.updateDocumentTitle(loaded.sessionNumber, directName);
    } else {
      this.courseName.set('');
      this.updateDocumentTitle(loaded.sessionNumber, 'Sin curso');
      if (loaded.courseId && typeof this.mote2Service.getCourses === 'function') {
        this.mote2Service
          .getCourses()
          .pipe(
            catchError(() => of([])),
            takeUntilDestroyed(this.destroyRef)
          )
          .subscribe((courses) => {
            const current = this.report();
            if (!current || String(current.roomId) !== String(loaded.roomId)) {
              return;
            }
            const found = Array.isArray(courses)
              ? courses.find((c) => String(c._id) === String(loaded.courseId))
              : undefined;
            if (found?.name) {
              this.courseName.set(found.name);
              this.updateDocumentTitle(current.sessionNumber, found.name);
            }
          });
      }
    }

    if (this.viewReady) {
      queueMicrotask(() => this.renderChart());
    }
  }

  private updateDocumentTitle(sessionNumber: number, courseName: string): void {
    if (this.document) {
      const resolvedCourse = (courseName || '').trim() || 'Sin curso';
      this.document.title = `MoTE-2 - Informe Sesión #${sessionNumber} - ${resolvedCourse}`;
    }
  }

  private restoreDocumentTitle(): void {
    if (this.document) {
      this.document.title = this.originalTitle;
    }
  }

  setChartDimension(dimension: 'comprehension' | 'affective'): void {
    if (this.chartDimension() === dimension) {
      return;
    }
    this.chartDimension.set(dimension);
    this.renderChart();
  }

  submitFeedback(teacherModifiedNextPlan: boolean): void {
    const id = this.roomId();
    if (!id || this.savingFeedback()) {
      return;
    }
    this.savingFeedback.set(true);
    this.feedbackMessage.set('');
    this.feedbackError.set('');

    this.mote2Service
      .updateSessionReportFeedback(id, teacherModifiedNextPlan)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.savingFeedback.set(false);
          const mergedCourseName = updated.courseName || this.courseName() || undefined;
          const merged: SessionReport = mergedCourseName
            ? { ...updated, courseName: mergedCourseName }
            : updated;
          this.report.set(merged);
          this.feedbackMessage.set(
            merged.teacherModifiedNextPlan
              ? 'Respuesta registrada: Sí realizarás ajustes en la siguiente planificación.'
              : 'Respuesta registrada: No realizarás ajustes en la siguiente planificación.'
          );
        },
        error: () => {
          this.savingFeedback.set(false);
          this.feedbackError.set(
            'No se pudo guardar tu respuesta. Intenta nuevamente.'
          );
        },
      });
  }

  printReport(): void {
    window.print();
  }

  formatDuration(minutes: number | null): string {
    if (minutes === null || minutes === undefined || Number.isNaN(minutes)) {
      return '—';
    }
    const rounded = Math.round(minutes * 10) / 10;
    return `${rounded} min`;
  }

  formatDelta(deltaMin: number | null): string {
    if (deltaMin === null || deltaMin === undefined || Number.isNaN(deltaMin)) {
      return '';
    }
    const rounded = Math.round(deltaMin * 10) / 10;
    const sign = rounded > 0 ? '+' : '';
    return `${sign}${rounded} min`;
  }

  formatGapPp(deltaPct: number): string {
    const sign = deltaPct > 0 ? '+' : '';
    return `${sign}${deltaPct.toFixed(1)} pp`;
  }

  getDimensionLabel(dim?: string): string {
    switch ((dim || '').toLowerCase()) {
      case 'comprehension':
        return 'Comprensión';
      case 'affective':
        return 'Afectivo';
      case 'participation':
        return 'Participación';
      case 'pedagogical':
        return 'Estrategia';
      default:
        return 'Sugerencia';
    }
  }

  private destroyChart(): void {
    if (this.chartInstance) {
      this.chartInstance.destroy();
      this.chartInstance = null;
    }
  }

  private renderChart(): void {
    const canvas = this.chartCanvasRef?.nativeElement;
    const list = this.segments();
    if (!canvas || list.length === 0) {
      this.destroyChart();
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    this.destroyChart();

    const dim = this.chartDimension();
    const isComprehension = dim === 'comprehension';
    const dimTitle = isComprehension
      ? 'Incomprensión estimada (%)'
      : 'Afecto negativo estimado (%)';

    const labels = list.map((seg) => {
      const shortTitle =
        seg.title.length > 26 ? `${seg.title.slice(0, 25)}…` : seg.title;
      return `S${seg.displayOrder}: ${shortTitle}`;
    });

    const dimValues = list.map((seg) =>
      isComprehension ? seg.comprehension : seg.affective
    );
    const posteriorData = dimValues.map((d) => d.posteriorMeanPct);
    const rawScatterData = dimValues.map((d, idx) =>
      d.rawTotal > 0 ? { x: idx, y: d.rawPct } : null
    ).filter((point): point is { x: number; y: number } => point !== null);

    const thresholdPct = dimValues[0]?.thresholdPct ?? 25;

    const barColors = list.map((seg) => {
      if (seg.classification === 'atencion_sugerida') {
        return 'rgba(220, 38, 38, 0.78)';
      }
      if (seg.classification === 'datos_insuficientes') {
        return 'rgba(148, 163, 184, 0.65)';
      }
      return 'rgba(13, 148, 136, 0.78)';
    });

    const barBorders = list.map((seg) => {
      if (seg.classification === 'atencion_sugerida') {
        return '#b91c1c';
      }
      if (seg.classification === 'datos_insuficientes') {
        return '#64748b';
      }
      return '#0f766e';
    });

    const credibleIntervalPlugin: Plugin = {
      id: 'mote2CredibleIntervals',
      afterDatasetsDraw: (chart) => {
        const { ctx: c, chartArea, scales } = chart;
        const yScale = scales['y'];
        if (!yScale || !chartArea) {
          return;
        }

        c.save();

        // Línea de referencia del umbral (tau = 25%)
        const thresholdY = yScale.getPixelForValue(thresholdPct);
        if (thresholdY >= chartArea.top && thresholdY <= chartArea.bottom) {
          c.beginPath();
          c.setLineDash([6, 4]);
          c.strokeStyle = '#d97706';
          c.lineWidth = 1.5;
          c.moveTo(chartArea.left, thresholdY);
          c.lineTo(chartArea.right, thresholdY);
          c.stroke();
          c.setLineDash([]);

          c.fillStyle = '#92400e';
          c.font = '600 11px sans-serif';
          c.textAlign = 'right';
          c.fillText(`Umbral ${thresholdPct}%`, chartArea.right - 4, thresholdY - 5);
        }

        // Bigotes de intervalo creíble del 95 %
        const meta = chart.getDatasetMeta(0);
        c.strokeStyle = '#0f172a';
        c.lineWidth = 2;
        const capHalfWidth = 7;

        meta.data.forEach((barEl, index) => {
          const d = dimValues[index];
          if (!d || d.ciLowerPct === null || d.ciUpperPct === null) {
            return;
          }
          const x = barEl.x;
          const yLow = yScale.getPixelForValue(d.ciLowerPct);
          const yHigh = yScale.getPixelForValue(d.ciUpperPct);

          c.beginPath();
          c.moveTo(x, yLow);
          c.lineTo(x, yHigh);
          c.moveTo(x - capHalfWidth, yLow);
          c.lineTo(x + capHalfWidth, yLow);
          c.moveTo(x - capHalfWidth, yHigh);
          c.lineTo(x + capHalfWidth, yHigh);
          c.stroke();
        });

        c.restore();
      },
    };

    const config: ChartConfiguration = {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            type: 'bar',
            label: dimTitle,
            data: posteriorData,
            backgroundColor: barColors,
            borderColor: barBorders,
            borderWidth: 1.5,
            borderRadius: 6,
            maxBarThickness: 56,
            order: 2,
          },
          {
            type: 'scatter',
            label: 'Observado crudo (k/n %)',
            data: rawScatterData,
            backgroundColor: '#173264',
            borderColor: '#ffffff',
            borderWidth: 1.5,
            pointStyle: 'rectRot',
            pointRadius: 6,
            order: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            callbacks: {
              title: (items) => {
                const first = items[0];
                const idx =
                  first?.dataset?.type === 'scatter'
                    ? Math.round(first.parsed?.x ?? first.dataIndex ?? 0)
                    : first?.dataIndex ?? 0;
                const seg = list[idx];
                return seg ? `Segmento ${seg.displayOrder}: ${seg.title}` : '';
              },
              label: (context) => {
                const idx =
                  context.dataset.type === 'scatter'
                    ? Math.round(context.parsed?.x ?? context.dataIndex)
                    : context.dataIndex;
                const seg = list[idx];
                const d = dimValues[idx];
                if (!seg || !d) {
                  return '';
                }
                if (context.dataset.type === 'scatter') {
                  return `Crudo observado: ${d.rawCount}/${d.rawTotal} (${d.rawPct.toFixed(1)}%)`;
                }
                const lines = [
                  `Estimación bayesiana: ${d.posteriorMeanPct.toFixed(1)}%`,
                ];
                if (d.ciLowerPct !== null && d.ciUpperPct !== null) {
                  lines.push(
                    `IC 95 %: [${d.ciLowerPct.toFixed(1)}% – ${d.ciUpperPct.toFixed(1)}%]`
                  );
                }
                lines.push(
                  `Crudo: ${d.rawCount}/${d.rawTotal} (${d.rawPct.toFixed(1)}%)`
                );
                if (d.probAboveThresholdPct !== null) {
                  lines.push(
                    `P(p > ${d.thresholdPct}%): ${d.probAboveThresholdPct.toFixed(1)}%`
                  );
                }
                lines.push(`Estado: ${seg.classificationLabel}`);
                return lines;
              },
            },
          },
        },
        scales: {
          y: {
            min: 0,
            max: 100,
            title: {
              display: true,
              text: 'Porcentaje (%)',
              color: '#334155',
              font: { weight: 'bold' },
            },
            ticks: {
              callback: (val) => `${val}%`,
              color: '#475569',
            },
            grid: {
              color: '#e2e8f0',
            },
          },
          x: {
            ticks: {
              color: '#334155',
              font: { size: 11 },
            },
            grid: {
              display: false,
            },
          },
        },
      },
      plugins: [credibleIntervalPlugin],
    };

    this.chartInstance = new Chart(ctx, config);
  }
}
