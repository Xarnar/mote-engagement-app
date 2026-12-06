import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { LayoutComponent } from './layout.component';
import { RoomService } from 'src/app/services/room.service';
import { FlashquestionsService } from 'src/app/services/flashquestions.service';
import { NotificationsService } from 'src/app/services/notifications.service';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';
import { SocketService } from 'src/app/services/socket.service';
import { AuthService } from 'src/app/services/auth.service';
import { TokenService } from 'src/app/services/token.service';
import {
  OpenQuickPollEvent,
  SessionEndedEvent,
  SessionPlan,
  StudentModality,
} from 'src/app/interfaces/mote2.interface';

describe('Student LayoutComponent (MoTE-2)', () => {
  let fixture: ComponentFixture<LayoutComponent>;
  let component: LayoutComponent;
  let activePlanSig: ReturnType<typeof signal<SessionPlan | null>>;
  let modalitySig: ReturnType<typeof signal<StudentModality | null>>;
  let pendingPollSig: ReturnType<typeof signal<OpenQuickPollEvent | null>>;
  let sessionEnded$: Subject<SessionEndedEvent>;
  let roomSpy: jasmine.SpyObj<RoomService>;
  let socketMock: any;
  let router: Router;

  beforeEach(async () => {
    activePlanSig = signal<SessionPlan | null>({
      _id: 'plan-1',
      roomId: 'room-1',
      courseId: 'c-1',
      teacherId: 't-1',
      currentSegmentIndex: 0,
      createdAt: '2026-12-06T10:00:00Z',
      segments: [
        {
          order: 0,
          title: 'Conceptos base',
          type: 'exposicion',
          plannedDurationMin: 10,
          objective: '',
          anticipatedDifficulty: false,
          status: 'active',
          startedAt: '2026-12-06T10:00:00Z',
          endedAt: null,
          actualDurationMin: null,
        },
      ],
    });
    modalitySig = signal<StudentModality | null>(null);
    pendingPollSig = signal<OpenQuickPollEvent | null>(null);
    sessionEnded$ = new Subject<SessionEndedEvent>();

    const mote2Mock = {
      activePlan: activePlanSig,
      currentSegment: computed(() => {
        const p = activePlanSig();
        return p && p.currentSegmentIndex >= 0 ? p.segments[p.currentSegmentIndex] : null;
      }),
      studentModality: modalitySig,
      pendingQuickPoll: pendingPollSig,
      syncStudentModalityFromSession: jasmine.createSpy('syncStudentModalityFromSession'),
      ensureSessionPlanLoaded: jasmine
        .createSpy('ensureSessionPlanLoaded')
        .and.returnValue(of(activePlanSig())),
      setStudentModality: jasmine
        .createSpy('setStudentModality')
        .and.callFake((m: StudentModality) => modalitySig.set(m)),
      getEffectiveStudentModality: () => modalitySig() ?? 'no_especificado',
      dismissQuickPoll: jasmine.createSpy('dismissQuickPoll'),
      clearStudentState: jasmine.createSpy('clearStudentState'),
    };

    roomSpy = jasmine.createSpyObj('RoomService', [
      'getRoomCode',
      'getRoomId',
      'joinRoom',
      'clearStudentSession',
    ]);
    roomSpy.getRoomCode.and.returnValue('AB12');
    roomSpy.getRoomId.and.returnValue('room-1');

    socketMock = {
      onSessionEnded: () => sessionEnded$.asObservable(),
      onSuccess: () => new Subject<string>().asObservable(),
      onError: () => new Subject<string>().asObservable(),
      disconnect: jasmine.createSpy('disconnect'),
      submitQuickPoll: jasmine.createSpy('submitQuickPoll'),
    };

    const flashMock = {
      getQuestionAdmin: () => signal(''),
      getBannerVisible: () => signal(false),
      dismissBanner: jasmine.createSpy('dismissBanner'),
    };

    const notifSpy = jasmine.createSpyObj('NotificationsService', [
      'reqNotificationPermission',
      'launchNotification',
    ]);

    const authSpy = jasmine.createSpyObj('AuthService', ['logout']);
    const tokenSpy = jasmine.createSpyObj('TokenService', ['getToken']);

    await TestBed.configureTestingModule({
      imports: [LayoutComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        { provide: Mote2SessionService, useValue: mote2Mock },
        { provide: RoomService, useValue: roomSpy },
        { provide: SocketService, useValue: socketMock },
        { provide: FlashquestionsService, useValue: flashMock },
        { provide: NotificationsService, useValue: notifSpy },
        { provide: AuthService, useValue: authSpy },
        { provide: TokenService, useValue: tokenSpy },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);

    fixture = TestBed.createComponent(LayoutComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('displays active segment indicator and sends chosen modality via joinRoom', () => {
    expect(fixture.nativeElement.textContent).toContain('Conceptos base');
    expect(component.showModalitySelector).toBeTrue();

    component.chooseModality('distancia');
    fixture.detectChanges();

    expect(modalitySig()).toBe('distancia');
    expect(roomSpy.joinRoom).toHaveBeenCalledWith('AB12', undefined, 'distancia');
    expect(component.showModalitySelector).toBeFalse();
  });

  it('shows closure overlay, cleans student session, and redirects to /auth on sessionEnded', () => {
    sessionEnded$.next({
      roomId: 'room-1',
      roomCode: 'AB12',
      status: false,
      endedAt: '2026-12-06T11:00:00Z',
    });
    fixture.detectChanges();

    expect(component.sessionEndedVisible()).toBeTrue();
    expect(roomSpy.clearStudentSession).toHaveBeenCalled();
    expect(socketMock.disconnect).toHaveBeenCalled();

    component.redirectAfterSessionEnd();
    expect(router.navigate).toHaveBeenCalledWith(['/auth']);
  });
});
