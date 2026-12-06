import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { SessionReportComponent } from './session-report.component';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';
import { SessionReport } from 'src/app/interfaces/mote2.interface';

describe('SessionReportComponent', () => {
  let fixture: ComponentFixture<SessionReportComponent>;
  let component: SessionReportComponent;
  let mote2Spy: jasmine.SpyObj<Mote2SessionService>;
  let paramMap$: BehaviorSubject<any>;

  const mockReport: SessionReport = {
    _id: 'rep-1',
    roomId: 'room-42',
    courseId: 'course-1',
    sessionNumber: 3,
    generatedAt: '2026-12-06T15:30:00.000Z',
    narrativeText: 'La sesión #3 cerró con 3 segmentos evaluados y 1 alerta.',
    narrativeSource: 'llm',
    passedVerification: true,
    teacherModifiedNextPlan: null,
    segmentsAnalysis: [
      {
        segmentIndex: 0,
        order: 0,
        title: 'Introducción',
        type: 'exposicion',
        plannedDurationMin: 10,
        actualDurationMin: 9.5,
        anticipatedDifficulty: false,
        classification: 'sin_alertas',
        rawMetrics: {
          segmentIndex: 0,
          title: 'Introducción',
          type: 'exposicion',
          plannedDurationMin: 10,
          actualDurationMin: 9.5,
          anticipatedDifficulty: false,
          connectedCount: 20,
          quickResponses: {
            total: 12,
            responseRate: 0.6,
            incomprehensionCount: 1,
            incomprehensionRate: 0.0833,
            negativeAffectCount: 1,
            negativeAffectRate: 0.0833,
          },
        },
        analytics: {
          source: 'bayesian_service',
          classification: 'sin_alertas',
          classificationLabel: 'Sin alertas',
          comprehensionAlert: false,
          affectiveAlert: false,
          posteriorIncomprehension: 0.125,
          posteriorNegativeAffect: 0.11,
          comprehension: {
            observedSuccesses: 1,
            observedTrials: 12,
            rawRate: 0.0833,
            rawPct: 8.33,
            posteriorMean: 0.125,
            posteriorMeanPct: 12.5,
            credibleInterval95: {
              lower: 0.04,
              upper: 0.26,
              lowerPct: 4.0,
              upperPct: 26.0,
              width: 0.22,
              level: 0.95,
            },
            threshold: 0.25,
            thresholdPct: 25,
            probAboveThreshold: 0.04,
            probAboveThresholdPct: 4.0,
          },
          affective: {
            observedSuccesses: 1,
            observedTrials: 12,
            rawRate: 0.0833,
            rawPct: 8.33,
            posteriorMean: 0.11,
            posteriorMeanPct: 11.0,
            credibleInterval95: {
              lower: 0.03,
              upper: 0.24,
              lowerPct: 3.0,
              upperPct: 24.0,
              width: 0.21,
              level: 0.95,
            },
            threshold: 0.25,
            thresholdPct: 25,
            probAboveThreshold: 0.02,
            probAboveThresholdPct: 2.0,
          },
          modalityBreakdown: {
            aula: {
              quickResponsesCount: 9,
              hiddenForAnonymity: false,
              incomprehensionCount: 1,
              incomprehensionRate: 0.1111,
              incomprehensionPct: 11.1,
              negativeAffectCount: 1,
              negativeAffectRate: 0.1111,
              negativeAffectPct: 11.1,
              activitiesCount: 4,
              uniqueParticipants: 9,
            },
            distancia: {
              quickResponsesCount: 3,
              hiddenForAnonymity: true,
              incomprehensionCount: null,
              incomprehensionRate: null,
              incomprehensionPct: null,
              negativeAffectCount: null,
              negativeAffectRate: null,
              negativeAffectPct: null,
              activitiesCount: 1,
              uniqueParticipants: 3,
            },
          },
          modalityGap: null,
          suggestions: [],
        },
      },
      {
        segmentIndex: 1,
        order: 1,
        title: 'Algoritmo Dijkstra',
        type: 'evaluacion',
        plannedDurationMin: 15,
        actualDurationMin: 21,
        anticipatedDifficulty: false,
        classification: 'atencion_sugerida',
        rawMetrics: {
          segmentIndex: 1,
          title: 'Algoritmo Dijkstra',
          type: 'evaluacion',
          plannedDurationMin: 15,
          actualDurationMin: 21,
          anticipatedDifficulty: false,
          connectedCount: 20,
          quickResponses: {
            total: 10,
            responseRate: 0.5,
            incomprehensionCount: 8,
            incomprehensionRate: 0.8,
            negativeAffectCount: 6,
            negativeAffectRate: 0.6,
          },
        },
        analytics: {
          source: 'bayesian_service',
          classification: 'atencion_sugerida',
          classificationLabel: 'Atención sugerida',
          comprehensionAlert: true,
          affectiveAlert: true,
          comprehension: {
            observedSuccesses: 8,
            observedTrials: 10,
            rawRate: 0.8,
            rawPct: 80,
            posteriorMean: 0.41,
            posteriorMeanPct: 41.0,
            credibleInterval95: {
              lower: 0.25,
              upper: 0.58,
              lowerPct: 25.0,
              upperPct: 58.0,
              width: 0.33,
              level: 0.95,
            },
            threshold: 0.25,
            thresholdPct: 25,
            probAboveThreshold: 0.97,
            probAboveThresholdPct: 97.0,
          },
          affective: {
            observedSuccesses: 6,
            observedTrials: 10,
            rawRate: 0.6,
            rawPct: 60,
            posteriorMean: 0.34,
            posteriorMeanPct: 34.0,
            credibleInterval95: {
              lower: 0.19,
              upper: 0.51,
              lowerPct: 19.0,
              upperPct: 51.0,
              width: 0.32,
              level: 0.95,
            },
            threshold: 0.25,
            thresholdPct: 25,
            probAboveThreshold: 0.88,
            probAboveThresholdPct: 88.0,
          },
          suggestions: [
            {
              code: 'DURATION_EXCEEDED_WITH_INCOMPREHENSION',
              dimension: 'comprehension',
              text: 'Considerar dividir el segmento o reducir su contenido.',
            },
          ],
        },
      },
      {
        segmentIndex: 2,
        order: 2,
        title: 'Cierre',
        type: 'discusion',
        plannedDurationMin: 5,
        actualDurationMin: 4,
        anticipatedDifficulty: false,
        classification: 'datos_insuficientes',
        rawMetrics: {
          segmentIndex: 2,
          title: 'Cierre',
          type: 'discusion',
          plannedDurationMin: 5,
          actualDurationMin: 4,
          anticipatedDifficulty: false,
          connectedCount: 20,
          quickResponses: {
            total: 2,
            responseRate: 0.1,
            incomprehensionCount: 0,
            incomprehensionRate: 0,
            negativeAffectCount: 0,
            negativeAffectRate: 0,
          },
        },
        analytics: {
          source: 'bayesian_service',
          classification: 'datos_insuficientes',
          suggestions: [
            {
              code: 'INSUFFICIENT_DATA',
              dimension: 'participation',
              text: 'Recordar la consulta rápida al cierre del segmento para aumentar la participación.',
            },
          ],
        },
      },
    ],
  };

  beforeEach(async () => {
    paramMap$ = new BehaviorSubject(convertToParamMap({ roomId: 'room-42' }));
    mote2Spy = jasmine.createSpyObj('Mote2SessionService', [
      'getSessionReportByRoom',
      'updateSessionReportFeedback',
    ]);
    mote2Spy.getSessionReportByRoom.and.returnValue(of(mockReport));
    mote2Spy.updateSessionReportFeedback.and.callFake((_roomId, value) =>
      of({ ...mockReport, teacherModifiedNextPlan: value })
    );

    await TestBed.configureTestingModule({
      imports: [SessionReportComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        { provide: Mote2SessionService, useValue: mote2Spy },
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable() } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SessionReportComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('loads report via GET /session-reports/room/:roomId and shows IA verificada badge', () => {
    expect(mote2Spy.getSessionReportByRoom).toHaveBeenCalledWith('room-42');
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('IA verificada');
    expect(text).toContain('Sin alertas');
    expect(text).toContain('Atención sugerida');
    expect(text).toContain('Datos insuficientes');
    expect(text).toContain('Considerar dividir el segmento o reducir su contenido.');
  });

  it('shows Plantilla determinista badge when narrativeSource is template', () => {
    component.report.set({ ...mockReport, narrativeSource: 'template' });
    fixture.detectChanges();
    expect(component.narrativeBadge().label).toBe('Plantilla determinista');
  });

  it('respects hiddenForAnonymity on hybrid modality breakdown', () => {
    const seg0 = component.segments()[0];
    expect(seg0.distancia.hiddenForAnonymity).toBeTrue();
    expect(seg0.distancia.incomprehensionPct).toBeNull();
    expect(seg0.distancia.incomprehensionCount).toBeNull();

    const badge = fixture.nativeElement.querySelector('[data-testid="hidden-anonymity-badge"]');
    expect(badge?.textContent).toContain('Oculto por anonimato');
  });

  it('submits teacher planning adjustment feedback (PATCH) and supports window.print()', () => {
    component.submitFeedback(true);
    expect(mote2Spy.updateSessionReportFeedback).toHaveBeenCalledWith('room-42', true);
    expect(component.report()?.teacherModifiedNextPlan).toBeTrue();

    const printSpy = spyOn(window, 'print');
    component.printReport();
    expect(printSpy).toHaveBeenCalled();
  });
});
