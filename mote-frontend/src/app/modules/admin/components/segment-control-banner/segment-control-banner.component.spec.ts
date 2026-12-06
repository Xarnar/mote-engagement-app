import { signal, computed } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { ConfirmationService } from 'primeng/api';
import { SegmentControlBannerComponent } from './segment-control-banner.component';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';
import { RoomService } from 'src/app/services/room.service';
import { SocketService } from 'src/app/services/socket.service';
import { TokenService } from 'src/app/services/token.service';
import {
  QuickPollProgressEvent,
  SessionEndedEvent,
  SessionPlan,
} from 'src/app/interfaces/mote2.interface';

describe('SegmentControlBannerComponent', () => {
  let fixture: ComponentFixture<SegmentControlBannerComponent>;
  let component: SegmentControlBannerComponent;
  let activePlanSig: ReturnType<typeof signal<SessionPlan | null>>;
  let progressSig: ReturnType<typeof signal<QuickPollProgressEvent | null>>;
  let activePollIdxSig: ReturnType<typeof signal<number | null>>;
  let sessionEnded$: Subject<SessionEndedEvent>;
  let error$: Subject<string>;
  let socketSpy: any;
  let roomSpy: jasmine.SpyObj<RoomService>;
  let mote2Mock: any;
  let router: Router;

  const basePlan = (currentSegmentIndex: number): SessionPlan => ({
    _id: 'plan-1',
    roomId: 'room-1',
    courseId: 'course-1',
    teacherId: 'teacher-1',
    currentSegmentIndex,
    createdAt: '2026-12-06T10:00:00Z',
    segments: [
      {
        order: 0,
        title: 'Exposición inicial',
        type: 'exposicion',
        plannedDurationMin: 15,
        objective: 'Presentar tema',
        anticipatedDifficulty: false,
        status: currentSegmentIndex === 0 ? 'active' : currentSegmentIndex > 0 ? 'completed' : 'pending',
        startedAt: currentSegmentIndex >= 0 ? new Date(Date.now() - 65000).toISOString() : null,
        endedAt: null,
        actualDurationMin: null,
      },
      {
        order: 1,
        title: 'Taller práctico',
        type: 'actividad',
        plannedDurationMin: 20,
        objective: 'Ejercicios',
        anticipatedDifficulty: true,
        status: currentSegmentIndex === 1 ? 'active' : 'pending',
        startedAt: currentSegmentIndex === 1 ? new Date().toISOString() : null,
        endedAt: null,
        actualDurationMin: null,
      },
    ],
  });

  beforeEach(async () => {
    activePlanSig = signal<SessionPlan | null>(basePlan(-1));
    progressSig = signal<QuickPollProgressEvent | null>(null);
    activePollIdxSig = signal<number | null>(null);
    sessionEnded$ = new Subject<SessionEndedEvent>();
    error$ = new Subject<string>();

    mote2Mock = {
      activePlan: activePlanSig,
      currentSegment: computed(() => {
        const p = activePlanSig();
        return p && p.currentSegmentIndex >= 0 ? p.segments[p.currentSegmentIndex] : null;
      }),
      quickPollProgress: progressSig,
      activeQuickPollSegmentIndex: activePollIdxSig,
      lastEndedReport: signal(null),
      ensureSessionPlanLoaded: jasmine
        .createSpy('ensureSessionPlanLoaded')
        .and.returnValue(of(activePlanSig())),
      markQuickPollTriggered: jasmine
        .createSpy('markQuickPollTriggered')
        .and.callFake((idx: number) => activePollIdxSig.set(idx)),
      clearSessionState: jasmine.createSpy('clearSessionState'),
    };

    socketSpy = {
      startSegment: jasmine.createSpy('startSegment'),
      nextSegment: jasmine.createSpy('nextSegment'),
      triggerQuickPoll: jasmine.createSpy('triggerQuickPoll'),
      endSession: jasmine.createSpy('endSession'),
      onSessionEnded: () => sessionEnded$.asObservable(),
      onError: () => error$.asObservable(),
    };

    roomSpy = jasmine.createSpyObj('RoomService', [
      'getRoomId',
      'getRoomCode',
      'joinRoom',
      'clearAdminRoomState',
    ]);
    roomSpy.getRoomId.and.returnValue('room-1');
    roomSpy.getRoomCode.and.returnValue('AB12');

    const tokenSpy = jasmine.createSpyObj('TokenService', ['getToken']);
    tokenSpy.getToken.and.returnValue('admin-jwt');

    await TestBed.configureTestingModule({
      imports: [SegmentControlBannerComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        { provide: Mote2SessionService, useValue: mote2Mock },
        { provide: SocketService, useValue: socketSpy },
        { provide: RoomService, useValue: roomSpy },
        { provide: TokenService, useValue: tokenSpy },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);

    fixture = TestBed.createComponent(SegmentControlBannerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('emits startSegment before session starts and nextSegment when active', () => {
    component.startFirstSegment();
    expect(socketSpy.startSegment).toHaveBeenCalledWith({
      roomId: 'room-1',
      roomCode: 'AB12',
      segmentIndex: 0,
      token: 'admin-jwt',
    });

    activePlanSig.set(basePlan(0));
    fixture.detectChanges();

    component.advanceNextSegment();
    expect(socketSpy.nextSegment).toHaveBeenCalledWith({
      roomId: 'room-1',
      roomCode: 'AB12',
      token: 'admin-jwt',
    });
  });

  it('emits triggerQuickPoll and renders live quickPollProgress counter', () => {
    activePlanSig.set(basePlan(0));
    fixture.detectChanges();

    component.launchQuickPoll();
    expect(socketSpy.triggerQuickPoll).toHaveBeenCalledWith({
      roomId: 'room-1',
      roomCode: 'AB12',
      segmentIndex: 0,
      segmentTitle: 'Exposición inicial',
      token: 'admin-jwt',
    });

    progressSig.set({
      roomId: 'room-1',
      segmentIndex: 0,
      respondedCount: 7,
      connectedCount: 14,
      incomprehensionCount: 2,
      negativeAffectCount: 1,
      byModality: { aula: 4, distancia: 3, no_especificado: 0 },
    });
    fixture.detectChanges();

    const counterEl = fixture.nativeElement.querySelector('[data-testid="quick-poll-counter"]');
    expect(counterEl?.textContent).toContain('7');
    expect(counterEl?.textContent).toContain('14');
    expect(counterEl?.textContent).toContain('50%');
  });

  it('asks PrimeNG confirmation before endSession and navigates to sessionReport on sessionEnded', () => {
    const confirmService = fixture.debugElement.injector.get(ConfirmationService);
    spyOn(confirmService, 'confirm').and.callFake((opts) => {
      opts.accept?.();
      return confirmService;
    });

    component.confirmEndSession();
    expect(confirmService.confirm).toHaveBeenCalled();
    expect(socketSpy.endSession).toHaveBeenCalledWith({
      roomId: 'room-1',
      roomCode: 'AB12',
      token: 'admin-jwt',
    });
    expect(component.isEndingSession()).toBeTrue();

    sessionEnded$.next({
      roomId: 'room-1',
      roomCode: 'AB12',
      status: false,
      endedAt: '2026-12-06T12:00:00Z',
      reportSaved: true,
    });

    expect(roomSpy.clearAdminRoomState).toHaveBeenCalled();
    expect(mote2Mock.clearSessionState).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith([
      '/admin/panel/sessionReport',
      'room-1',
    ]);
  });
});
