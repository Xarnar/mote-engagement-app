import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { FlashquestionsService } from './flashquestions.service';
import { SocketService } from './socket.service';
import { RoomService } from './room.service';
import { NotificationsService } from './notifications.service';
import { Activity } from '../interfaces/activity.interface';

describe('FlashquestionsService', () => {
  let service: FlashquestionsService;
  let putFlashSubject: Subject<string>;
  let closeFlashSubject: Subject<string>;
  let answerRealTimeSubject: Subject<Activity>;
  let mockSocketService: any;
  let roomServiceSpy: jasmine.SpyObj<RoomService>;
  let notificationsSpy: jasmine.SpyObj<NotificationsService>;

  beforeEach(() => {
    localStorage.clear();
    putFlashSubject = new Subject<string>();
    closeFlashSubject = new Subject<string>();
    answerRealTimeSubject = new Subject<Activity>();

    mockSocketService = {
      emit: jasmine.createSpy('emit'),
      on: jasmine.createSpy('on').and.callFake((event: string) => {
        if (event === 'putFlashQuestionsAdmin') {
          return putFlashSubject.asObservable();
        }
        if (event === 'closeFlashQuestion') {
          return closeFlashSubject.asObservable();
        }
        if (event === 'activityFlashquestionRealTime') {
          return answerRealTimeSubject.asObservable();
        }
        return new Subject().asObservable();
      }),
    };

    roomServiceSpy = jasmine.createSpyObj('RoomService', [
      'getRoomId',
      'getRoomCode',
      'getUserId',
    ]);
    roomServiceSpy.getRoomId.and.returnValue('room-fq-1');
    roomServiceSpy.getRoomCode.and.returnValue('FQ01');
    roomServiceSpy.getUserId.and.returnValue('user-1');

    notificationsSpy = jasmine.createSpyObj('NotificationsService', [
      'launchNotification',
    ]);

    TestBed.configureTestingModule({
      providers: [
        FlashquestionsService,
        { provide: SocketService, useValue: mockSocketService },
        { provide: RoomService, useValue: roomServiceSpy },
        { provide: NotificationsService, useValue: notificationsSpy },
      ],
    });

    service = TestBed.inject(FlashquestionsService);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('activates flash question on putFlashQuestionsAdmin and clears state on closeFlashQuestion', () => {
    putFlashSubject.next('  ¿Qué opinan del patrón Observer?  ');

    expect(service.getQuestionAdmin()()).toBe('¿Qué opinan del patrón Observer?');
    expect(service.getBannerVisible()()).toBeTrue();
    expect(service.getColor()()).toBe('#fffec8');
    expect(service.getNotificationQuestionUser()()).toBeFalse();
    expect(notificationsSpy.launchNotification).toHaveBeenCalledTimes(1);

    closeFlashSubject.next('Flashquestion closed.');

    expect(service.getQuestionAdmin()()).toBe('');
    expect(service.getBannerVisible()()).toBeFalse();
    expect(service.getColor()()).toBe('');
    expect(service.getNotificationQuestionUser()()).toBeTrue();
  });

  it('emits sendFlashQuestion and closeFlashQuestion over SocketService', () => {
    service.sendQuestion('  ¿Dudas sobre JWT?  ');
    expect(mockSocketService.emit).toHaveBeenCalledWith('sendFlashQuestion', {
      roomId: 'room-fq-1',
      roomCode: 'FQ01',
      question: '¿Dudas sobre JWT?',
      userId: 'user-1',
    });
    expect(localStorage.getItem('ActiveFlashQuestion')).toBe('¿Dudas sobre JWT?');

    service.closeQuestion();
    expect(mockSocketService.emit).toHaveBeenCalledWith('closeFlashQuestion', {
      roomId: 'room-fq-1',
      roomCode: 'FQ01',
    });
    expect(localStorage.getItem('ActiveFlashQuestion')).toBeNull();
  });
});
