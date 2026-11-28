import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Subject } from 'rxjs';
import { PollService } from './poll.service';
import { SocketService } from './socket.service';
import { RoomService } from './room.service';
import { Poll } from '../interfaces/poll.interface';

describe('PollService', () => {
  let service: PollService;
  let httpMock: HttpTestingController;
  let putPollsSubject: Subject<Poll>;
  let closePollSubject: Subject<string>;
  let mockSocketService: any;
  let roomServiceSpy: jasmine.SpyObj<RoomService>;

  beforeEach(() => {
    localStorage.clear();
    putPollsSubject = new Subject<Poll>();
    closePollSubject = new Subject<string>();

    mockSocketService = {
      emit: jasmine.createSpy('emit'),
      on: jasmine.createSpy('on').and.callFake((event: string) => {
        if (event === 'putPolls') {
          return putPollsSubject.asObservable();
        }
        if (event === 'closePoll') {
          return closePollSubject.asObservable();
        }
        return new Subject().asObservable();
      }),
    };

    roomServiceSpy = jasmine.createSpyObj('RoomService', ['getRoomCode']);
    roomServiceSpy.getRoomCode.and.returnValue('RM42');

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        PollService,
        { provide: SocketService, useValue: mockSocketService },
        { provide: RoomService, useValue: roomServiceSpy },
      ],
    });

    service = TestBed.inject(PollService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('activates consecutive polls cleanly when pollId changes and resets state on closePoll', () => {
    let activePoll = null as Poll | null;
    let isPollActive = false;

    service.getPoll$().subscribe((p) => (activePoll = p));
    service.isPollActive$().subscribe((active) => (isPollActive = active));

    const pollA: Poll = {
      _id: 'poll-A',
      pollTitle: 'Encuesta Inicial',
      startDate: new Date(),
      questions: [],
    };
    const pollB: Poll = {
      _id: 'poll-B',
      pollTitle: 'Encuesta Final',
      startDate: new Date(),
      questions: [],
    };

    putPollsSubject.next(pollA);
    expect(activePoll?._id).toBe('poll-A');
    expect(isPollActive).toBeTrue();

    // Student answers poll-A
    service.setPollSavedLocalStorage('poll-A');
    expect(service.isPollAnswered('poll-A')).toBeTrue();

    // Teacher sends poll-B -> stale pollSaved for poll-A is cleared and poll-B becomes active
    putPollsSubject.next(pollB);
    expect(activePoll?._id).toBe('poll-B');
    expect(isPollActive).toBeTrue();
    expect(service.isPollAnswered('poll-B')).toBeFalse();

    // Teacher closes poll -> active poll resets to null and inactive
    closePollSubject.next('Poll closed.');
    expect(activePoll).toBeNull();
    expect(isPollActive).toBeFalse();
  });

  it('emits sendPoll, closePoll, and savePollResponses over SocketService', () => {
    service.sendPoll('poll-123');
    expect(mockSocketService.emit).toHaveBeenCalledWith('sendPoll', {
      roomCode: 'RM42',
      idPoll: 'poll-123',
    });

    service.closePoll('poll-123');
    expect(mockSocketService.emit).toHaveBeenCalledWith('closePoll', {
      roomCode: 'RM42',
      idPoll: 'poll-123',
    });

    const payload = {
      roomId: 'room-1',
      pollId: 1,
      responses: [{ questionId: 'q1', option: [2] }],
    };
    service.savePollResponses(payload);
    expect(mockSocketService.emit).toHaveBeenCalledWith('savePollResponses', payload);
  });
});
