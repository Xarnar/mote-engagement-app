import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Subject } from 'rxjs';
import { environment } from 'src/environments/environment';
import { Mote2SessionService } from './mote2-session.service';
import { SocketService } from './socket.service';
import { RoomService } from './room.service';
import {
  OpenQuickPollEvent,
  QuickPollProgressEvent,
  SegmentChangedEvent,
  SessionPlan,
} from '../interfaces/mote2.interface';

describe('Mote2SessionService', () => {
  let service: Mote2SessionService;
  let httpMock: HttpTestingController;
  let segmentChanged$: Subject<SegmentChangedEvent>;
  let quickPollProgress$: Subject<QuickPollProgressEvent>;
  let openQuickPoll$: Subject<OpenQuickPollEvent>;
  let storedModality: 'aula' | 'distancia' | 'no_especificado' | null;
  let mockRoomService: any;

  beforeEach(() => {
    storedModality = null;
    segmentChanged$ = new Subject<SegmentChangedEvent>();
    quickPollProgress$ = new Subject<QuickPollProgressEvent>();
    openQuickPoll$ = new Subject<OpenQuickPollEvent>();

    const mockSocketService = {
      onSegmentChanged: () => segmentChanged$.asObservable(),
      onQuickPollProgress: () => quickPollProgress$.asObservable(),
      onOpenQuickPoll: () => openQuickPoll$.asObservable(),
    };

    mockRoomService = {
      getRoomId: jasmine.createSpy('getRoomId').and.returnValue('room-1'),
      getStudentModality: jasmine
        .createSpy('getStudentModality')
        .and.callFake(() => storedModality),
      setStudentModality: jasmine
        .createSpy('setStudentModality')
        .and.callFake((m: any) => {
          storedModality = m;
        }),
      clearStudentModality: jasmine
        .createSpy('clearStudentModality')
        .and.callFake(() => {
          storedModality = null;
        }),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        Mote2SessionService,
        { provide: SocketService, useValue: mockSocketService },
        { provide: RoomService, useValue: mockRoomService },
      ],
    });

    service = TestBed.inject(Mote2SessionService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('consumes all MoTE-2 REST endpoints with expected HTTP methods and paths', () => {
    service.getCourses(true).subscribe();
    const reqList = httpMock.expectOne(
      `${environment.baseUrl}/courses?active=true`
    );
    expect(reqList.request.method).toBe('GET');
    reqList.flush([]);

    service
      .createCourse({ name: 'Algoritmos', code: 'ALG-1', modality: 'hybrid' })
      .subscribe();
    const reqCreateCourse = httpMock.expectOne(`${environment.baseUrl}/courses`);
    expect(reqCreateCourse.request.method).toBe('POST');
    expect(reqCreateCourse.request.body).toEqual({
      name: 'Algoritmos',
      code: 'ALG-1',
      modality: 'hybrid',
    });
    reqCreateCourse.flush({ _id: 'c1', name: 'Algoritmos', code: 'ALG-1', modality: 'hybrid' });

    service.getCourseHistory('c1').subscribe();
    const reqHist = httpMock.expectOne(
      `${environment.baseUrl}/courses/c1/history`
    );
    expect(reqHist.request.method).toBe('GET');
    reqHist.flush({ courseId: 'c1', closedSessionsCount: 0, sessions: [] });

    service
      .createSessionPlan({
        courseId: 'c1',
        roomName: 'Clase 1',
        segments: [
          {
            order: 0,
            title: 'Intro',
            type: 'exposicion',
            plannedDurationMin: 15,
            objective: '',
            anticipatedDifficulty: false,
          },
        ],
      })
      .subscribe();
    const reqCreatePlan = httpMock.expectOne(
      `${environment.baseUrl}/session-plans`
    );
    expect(reqCreatePlan.request.method).toBe('POST');
    const mockPlan: SessionPlan = {
      _id: 'p1',
      roomId: 'room-1',
      courseId: 'c1',
      teacherId: 't1',
      currentSegmentIndex: -1,
      createdAt: '2026-12-06T10:00:00Z',
      segments: [
        {
          order: 0,
          title: 'Intro',
          type: 'exposicion',
          plannedDurationMin: 15,
          objective: '',
          anticipatedDifficulty: false,
          status: 'pending',
          startedAt: null,
          endedAt: null,
          actualDurationMin: null,
        },
      ],
    };
    reqCreatePlan.flush({ room: { _id: 'room-1', code: 'XY99' }, sessionPlan: mockPlan });
    expect(service.activePlan()?._id).toBe('p1');

    service.getSessionPlanByRoom('room-1').subscribe();
    const reqGetPlan = httpMock.expectOne(
      `${environment.baseUrl}/session-plans/room/room-1`
    );
    expect(reqGetPlan.request.method).toBe('GET');
    reqGetPlan.flush(mockPlan);

    service.getSessionReports().subscribe();
    const reqReportsAll = httpMock.expectOne(`${environment.baseUrl}/session-reports`);
    expect(reqReportsAll.request.method).toBe('GET');
    reqReportsAll.flush([]);

    service.getSessionReports('c1').subscribe();
    const reqReportsByCourse = httpMock.expectOne(
      `${environment.baseUrl}/session-reports?courseId=c1`
    );
    expect(reqReportsByCourse.request.method).toBe('GET');
    reqReportsByCourse.flush([]);

    service.getSessionReportByRoom('room-1').subscribe();
    const reqReport = httpMock.expectOne(
      `${environment.baseUrl}/session-reports/room/room-1`
    );
    expect(reqReport.request.method).toBe('GET');
    reqReport.flush({ roomId: 'room-1', sessionNumber: 1, segmentsAnalysis: [] });

    service.updateSessionReportFeedback('room-1', true).subscribe();
    const reqFeedback = httpMock.expectOne(
      `${environment.baseUrl}/session-reports/room/room-1/feedback`
    );
    expect(reqFeedback.request.method).toBe('PATCH');
    expect(reqFeedback.request.body).toEqual({ teacherModifiedNextPlan: true });
    reqFeedback.flush({ roomId: 'room-1', teacherModifiedNextPlan: true });
  });

  it('syncs reactive signals from segmentChanged, quickPollProgress, and openQuickPoll', () => {
    segmentChanged$.next({
      roomId: 'room-1',
      roomCode: 'XY99',
      currentSegmentIndex: 0,
      previousSegment: null,
      currentSegment: {
        order: 0,
        title: 'Bloque A',
        type: 'exposicion',
        plannedDurationMin: 10,
        objective: '',
        anticipatedDifficulty: false,
        status: 'active',
        startedAt: '2026-12-06T10:00:00Z',
        endedAt: null,
        actualDurationMin: null,
      },
      segments: [
        {
          order: 0,
          title: 'Bloque A',
          type: 'exposicion',
          plannedDurationMin: 10,
          objective: '',
          anticipatedDifficulty: false,
          status: 'active',
          startedAt: '2026-12-06T10:00:00Z',
          endedAt: null,
          actualDurationMin: null,
        },
        {
          order: 1,
          title: 'Bloque B',
          type: 'actividad',
          plannedDurationMin: 15,
          objective: '',
          anticipatedDifficulty: true,
          status: 'pending',
          startedAt: null,
          endedAt: null,
          actualDurationMin: null,
        },
      ],
    });

    expect(service.currentSegment()?.title).toBe('Bloque A');

    quickPollProgress$.next({
      roomId: 'room-1',
      segmentIndex: 0,
      respondedCount: 4,
      connectedCount: 12,
      incomprehensionCount: 1,
      negativeAffectCount: 0,
      byModality: { aula: 2, distancia: 2, no_especificado: 0 },
    });
    expect(service.quickPollProgress()?.respondedCount).toBe(4);

    // Transitioning to segment 1 resets previous poll progress
    segmentChanged$.next({
      roomId: 'room-1',
      roomCode: 'XY99',
      currentSegmentIndex: 1,
      previousSegment: null,
      currentSegment: null,
      segments: service.activePlan()!.segments,
    });
    expect(service.quickPollProgress()).toBeNull();

    openQuickPoll$.next({
      roomId: 'room-1',
      segmentIndex: 1,
      segmentTitle: 'Bloque B',
    });
    expect(service.pendingQuickPoll()?.segmentTitle).toBe('Bloque B');

    service.dismissQuickPoll();
    expect(service.pendingQuickPoll()).toBeNull();
  });

  it('persists and clears student modality with no_especificado fallback', () => {
    expect(service.getEffectiveStudentModality()).toBe('no_especificado');
    service.setStudentModality('distancia');
    expect(service.studentModality()).toBe('distancia');
    expect(service.getEffectiveStudentModality()).toBe('distancia');
    service.clearStudentState();
    expect(service.studentModality()).toBeNull();
    expect(service.getEffectiveStudentModality()).toBe('no_especificado');
  });
});
