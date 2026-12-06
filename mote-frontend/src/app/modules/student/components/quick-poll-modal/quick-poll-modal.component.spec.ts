import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Subject } from 'rxjs';
import { QuickPollModalComponent } from './quick-poll-modal.component';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';
import { RoomService } from 'src/app/services/room.service';
import { SocketService } from 'src/app/services/socket.service';
import { TokenService } from 'src/app/services/token.service';
import {
  OpenQuickPollEvent,
  StudentModality,
} from 'src/app/interfaces/mote2.interface';

describe('QuickPollModalComponent', () => {
  let fixture: ComponentFixture<QuickPollModalComponent>;
  let component: QuickPollModalComponent;
  let pendingPollSig: ReturnType<typeof signal<OpenQuickPollEvent | null>>;
  let modalitySig: ReturnType<typeof signal<StudentModality | null>>;
  let success$: Subject<string>;
  let error$: Subject<string>;
  let socketSpy: any;
  let mote2Mock: any;

  beforeEach(async () => {
    pendingPollSig = signal<OpenQuickPollEvent | null>(null);
    modalitySig = signal<StudentModality | null>('aula');
    success$ = new Subject<string>();
    error$ = new Subject<string>();

    mote2Mock = {
      pendingQuickPoll: pendingPollSig,
      studentModality: modalitySig,
      setStudentModality: jasmine
        .createSpy('setStudentModality')
        .and.callFake((m: StudentModality) => modalitySig.set(m)),
      getEffectiveStudentModality: jasmine
        .createSpy('getEffectiveStudentModality')
        .and.callFake(() => modalitySig() ?? 'no_especificado'),
      dismissQuickPoll: jasmine
        .createSpy('dismissQuickPoll')
        .and.callFake(() => pendingPollSig.set(null)),
    };

    socketSpy = {
      submitQuickPoll: jasmine.createSpy('submitQuickPoll'),
      onSuccess: () => success$.asObservable(),
      onError: () => error$.asObservable(),
    };

    const roomSpy = jasmine.createSpyObj('RoomService', [
      'getRoomId',
      'getRoomCode',
      'joinRoom',
    ]);
    roomSpy.getRoomId.and.returnValue('room-1');
    roomSpy.getRoomCode.and.returnValue('XY12');

    const tokenSpy = jasmine.createSpyObj('TokenService', ['getToken']);
    tokenSpy.getToken.and.returnValue('student-jwt');

    await TestBed.configureTestingModule({
      imports: [QuickPollModalComponent],
      providers: [
        provideNoopAnimations(),
        { provide: Mote2SessionService, useValue: mote2Mock },
        { provide: SocketService, useValue: socketSpy },
        { provide: RoomService, useValue: roomSpy },
        { provide: TokenService, useValue: tokenSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(QuickPollModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('opens when openQuickPoll arrives, blocks closing before answer, submits payload with modality, and allows closing', () => {
    expect(component.isVisible()).toBeFalse();

    pendingPollSig.set({
      roomId: 'room-1',
      segmentIndex: 2,
      segmentTitle: 'Árboles AVL',
    });
    fixture.detectChanges();

    expect(component.isVisible()).toBeTrue();
    expect(component.canSubmit()).toBeFalse();

    // Blocking before answering
    component.closeModal();
    expect(mote2Mock.dismissQuickPoll).not.toHaveBeenCalled();

    component.selectComprehension(1);
    component.selectAffective(0);
    expect(component.canSubmit()).toBeTrue();

    component.submit();
    expect(socketSpy.submitQuickPoll).toHaveBeenCalledWith({
      roomId: 'room-1',
      roomCode: 'XY12',
      segmentIndex: 2,
      comprehension: 1,
      affective: 0,
      modality: 'aula',
      token: 'student-jwt',
    });
    expect(component.submitted()).toBeTrue();

    success$.next('Quick poll response saved.');
    expect(component.serverConfirmed()).toBeTrue();

    component.closeModal();
    expect(mote2Mock.dismissQuickPoll).toHaveBeenCalled();
    expect(component.isVisible()).toBeFalse();
  });
});
