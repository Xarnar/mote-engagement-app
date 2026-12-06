import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { SessionReportsListComponent } from './session-reports-list.component';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';
import { Course, SessionReportSummary } from 'src/app/interfaces/mote2.interface';

describe('SessionReportsListComponent', () => {
  let fixture: ComponentFixture<SessionReportsListComponent>;
  let component: SessionReportsListComponent;
  let mote2Spy: jasmine.SpyObj<Mote2SessionService>;

  const mockCourses: Course[] = [
    {
      _id: 'c-1',
      name: 'Ingeniería de Software',
      code: 'SW-301',
      teacherId: 't-1',
      modality: 'hybrid',
      active: true,
      createdAt: '2026-12-01T10:00:00.000Z',
    },
    {
      _id: 'c-2',
      name: 'Bases de Datos',
      code: 'BD-202',
      teacherId: 't-1',
      modality: 'online',
      active: true,
      createdAt: '2026-12-02T10:00:00.000Z',
    },
  ];

  const mockReports: SessionReportSummary[] = [
    {
      reportId: 'r-1',
      roomId: 'room-101',
      courseId: 'c-1',
      courseName: 'Ingeniería de Software',
      courseCode: 'SW-301',
      courseModality: 'hybrid',
      sessionNumber: 2,
      generatedAt: '2026-12-06T16:30:00.000Z',
      segmentCount: 3,
      totalQuickResponses: 43,
      incomprehensionCount: 13,
      incomprehensionRate: 0.3023,
      negativeAffectCount: 11,
      negativeAffectRate: 0.2558,
      alertSegmentsCount: 1,
      okSegmentsCount: 1,
      insufficientSegmentsCount: 1,
      overallStatus: 'atencion_sugerida',
      narrativeSource: 'llm',
      passedVerification: true,
      teacherModifiedNextPlan: null,
    },
    {
      reportId: 'r-2',
      roomId: 'room-202',
      courseId: 'c-2',
      courseName: 'Bases de Datos',
      courseCode: 'BD-202',
      courseModality: 'online',
      sessionNumber: 1,
      generatedAt: '2026-12-05T14:00:00.000Z',
      segmentCount: 2,
      totalQuickResponses: 24,
      incomprehensionCount: 2,
      incomprehensionRate: 0.0833,
      negativeAffectCount: 1,
      negativeAffectRate: 0.0417,
      alertSegmentsCount: 0,
      okSegmentsCount: 2,
      insufficientSegmentsCount: 0,
      overallStatus: 'sin_alertas',
      narrativeSource: 'template',
      passedVerification: true,
      teacherModifiedNextPlan: true,
    },
  ];

  beforeEach(async () => {
    mote2Spy = jasmine.createSpyObj('Mote2SessionService', [
      'getCourses',
      'getSessionReports',
    ]);
    mote2Spy.getCourses.and.returnValue(of(mockCourses));
    mote2Spy.getSessionReports.and.callFake((courseId?: string) =>
      of(courseId ? mockReports.filter((r) => r.courseId === courseId) : mockReports)
    );

    await TestBed.configureTestingModule({
      imports: [SessionReportsListComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        { provide: Mote2SessionService, useValue: mote2Spy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SessionReportsListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('loads courses and lists all closed sessions with status, responses, and direct report links', () => {
    expect(mote2Spy.getCourses).toHaveBeenCalled();
    expect(mote2Spy.getSessionReports).toHaveBeenCalledWith(undefined);
    expect(component.reports().length).toBe(2);
    expect(component.kpiSummary().total).toBe(2);
    expect(component.kpiSummary().withAlerts).toBe(1);
    expect(component.kpiSummary().withoutAlerts).toBe(1);
    expect(component.kpiSummary().totalResponses).toBe(67);

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Ingeniería de Software');
    expect(text).toContain('Bases de Datos');
    expect(text).toContain('Atención sugerida');
    expect(text).toContain('Sin alertas');
    expect(text).toContain('IA verificada');

    const link: HTMLAnchorElement | null = fixture.nativeElement.querySelector(
      '[data-testid="open-report-room-101"]'
    );
    expect(link?.getAttribute('href')).toContain('/admin/panel/sessionReport/room-101');
  });

  it('filters closed sessions by selected course and clears filter cleanly', () => {
    component.onCourseFilterChange('c-2');
    fixture.detectChanges();

    expect(mote2Spy.getSessionReports).toHaveBeenCalledWith('c-2');
    expect(component.reports().length).toBe(1);
    expect(component.reports()[0].roomId).toBe('room-202');
    expect(component.hasActiveFilter()).toBeTrue();

    component.clearFilter();
    fixture.detectChanges();
    expect(component.hasActiveFilter()).toBeFalse();
    expect(component.reports().length).toBe(2);
  });

  it('shows friendly empty and error states', () => {
    mote2Spy.getSessionReports.and.returnValue(of([]));
    component.loadReports();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="empty-reports-state"]')
    ).toBeTruthy();

    mote2Spy.getSessionReports.and.returnValue(throwError(() => new Error('Network error')));
    component.loadReports();
    fixture.detectChanges();
    expect(component.errorMessage()).toContain('No se pudieron cargar los informes');
  });
});
