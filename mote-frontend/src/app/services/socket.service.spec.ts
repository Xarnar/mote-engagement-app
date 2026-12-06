import { TestBed } from '@angular/core/testing';
import { Socket } from 'ngx-socket-io';
import { Subject } from 'rxjs';
import { SocketService } from './socket.service';
import {
  OpenQuickPollEvent,
  QuickPollProgressEvent,
  SegmentChangedEvent,
  SessionEndedEvent,
} from '../interfaces/mote2.interface';

describe('SocketService (MoTE-2 events)', () => {
  let service: SocketService;
  let emitSpy: jasmine.Spy;
  let eventSubjects: Record<string, Subject<any>>;

  beforeEach(() => {
    eventSubjects = {};
    emitSpy = jasmine.createSpy('emit');

    const mockSocket = {
      connect: jasmine.createSpy('connect'),
      disconnect: jasmine.createSpy('disconnect'),
      emit: emitSpy,
      fromEvent: jasmine.createSpy('fromEvent').and.callFake((event: string) => {
        if (!eventSubjects[event]) {
          eventSubjects[event] = new Subject<any>();
        }
        return eventSubjects[event].asObservable();
      }),
    };

    TestBed.configureTestingModule({
      providers: [SocketService, { provide: Socket, useValue: mockSocket }],
    });

    service = TestBed.inject(SocketService);
  });

  it('emits MoTE-2 lifecycle events with expected event names and payloads', () => {
    service.joinRoom({
      roomCode: 'AB12',
      token: 'jwt-1',
      userId: 'u-1',
      modality: 'aula',
    });
    expect(emitSpy).toHaveBeenCalledWith(
      'joinRoom',
      { roomCode: 'AB12', token: 'jwt-1', userId: 'u-1', modality: 'aula' },
      undefined
    );

    service.startSegment({ roomId: 'r1', roomCode: 'AB12', segmentIndex: 0 });
    expect(emitSpy).toHaveBeenCalledWith(
      'startSegment',
      { roomId: 'r1', roomCode: 'AB12', segmentIndex: 0 },
      undefined
    );

    service.nextSegment({ roomId: 'r1', roomCode: 'AB12' });
    expect(emitSpy).toHaveBeenCalledWith(
      'nextSegment',
      { roomId: 'r1', roomCode: 'AB12' },
      undefined
    );

    service.triggerQuickPoll({
      roomId: 'r1',
      segmentIndex: 1,
      segmentTitle: 'Actividad',
    });
    expect(emitSpy).toHaveBeenCalledWith(
      'triggerQuickPoll',
      { roomId: 'r1', segmentIndex: 1, segmentTitle: 'Actividad' },
      undefined
    );

    service.submitQuickPoll({
      roomId: 'r1',
      segmentIndex: 1,
      comprehension: 1,
      affective: 0,
      modality: 'distancia',
    });
    expect(emitSpy).toHaveBeenCalledWith(
      'submitQuickPoll',
      {
        roomId: 'r1',
        segmentIndex: 1,
        comprehension: 1,
        affective: 0,
        modality: 'distancia',
      },
      undefined
    );

    service.endSession({ roomId: 'r1', roomCode: 'AB12' });
    expect(emitSpy).toHaveBeenCalledWith(
      'endSession',
      { roomId: 'r1', roomCode: 'AB12' },
      undefined
    );
  });

  it('exposes typed observables for segmentChanged, openQuickPoll, quickPollProgress, and sessionEnded', () => {
    let segEvent: SegmentChangedEvent | undefined;
    let pollEvent: OpenQuickPollEvent | undefined;
    let progressEvent: QuickPollProgressEvent | undefined;
    let endedEvent: SessionEndedEvent | undefined;

    service.onSegmentChanged().subscribe((e) => (segEvent = e));
    service.onOpenQuickPoll().subscribe((e) => (pollEvent = e));
    service.onQuickPollProgress().subscribe((e) => (progressEvent = e));
    service.onSessionEnded().subscribe((e) => (endedEvent = e));

    eventSubjects['segmentChanged'].next({
      roomId: 'r1',
      roomCode: 'AB12',
      currentSegmentIndex: 0,
      previousSegment: null,
      currentSegment: null,
      segments: [],
    });
    eventSubjects['openQuickPoll'].next({
      roomId: 'r1',
      segmentIndex: 0,
      segmentTitle: 'Intro',
    });
    eventSubjects['quickPollProgress'].next({
      roomId: 'r1',
      segmentIndex: 0,
      respondedCount: 5,
      connectedCount: 10,
      incomprehensionCount: 1,
      negativeAffectCount: 0,
      byModality: { aula: 3, distancia: 2, no_especificado: 0 },
    });
    eventSubjects['sessionEnded'].next({
      roomId: 'r1',
      roomCode: 'AB12',
      status: false,
      endedAt: '2026-12-06T12:00:00.000Z',
    });

    expect(segEvent?.currentSegmentIndex).toBe(0);
    expect(pollEvent?.segmentTitle).toBe('Intro');
    expect(progressEvent?.respondedCount).toBe(5);
    expect(endedEvent?.status).toBeFalse();
  });
});
