import { TestBed } from '@angular/core/testing';
import { ActivityService } from './activity.service';
import { SocketService } from './socket.service';
import { RoomService } from './room.service';
import { ACTIVITY } from '../modules/student/enums/activity.enum';

describe('ActivityService (MoTE-2 modality propagation)', () => {
  let service: ActivityService;
  let socketSpy: jasmine.SpyObj<SocketService>;
  let roomSpy: jasmine.SpyObj<RoomService>;

  beforeEach(() => {
    socketSpy = jasmine.createSpyObj('SocketService', ['emit']);
    roomSpy = jasmine.createSpyObj('RoomService', [
      'getUserId',
      'getStudentModality',
    ]);
    roomSpy.getUserId.and.returnValue('student-42');
    roomSpy.getStudentModality.and.returnValue(null);

    TestBed.configureTestingModule({
      providers: [
        ActivityService,
        { provide: SocketService, useValue: socketSpy },
        { provide: RoomService, useValue: roomSpy },
      ],
    });

    service = TestBed.inject(ActivityService);
  });

  it('defaults modality to no_especificado when student has not chosen one', () => {
    service.saveActivity('room-1', ACTIVITY.iDontGetIt);
    expect(socketSpy.emit).toHaveBeenCalledWith('saveActivity', {
      roomId: 'room-1',
      activityType: ACTIVITY.iDontGetIt,
      userId: 'student-42',
      modality: 'no_especificado',
    });
  });

  it('attaches persisted modality to saveActivity and saveComment', () => {
    roomSpy.getStudentModality.and.returnValue('aula');
    service.saveActivity('room-1', ACTIVITY.iloveit);
    expect(socketSpy.emit).toHaveBeenCalledWith('saveActivity', {
      roomId: 'room-1',
      activityType: ACTIVITY.iloveit,
      userId: 'student-42',
      modality: 'aula',
    });

    roomSpy.getStudentModality.and.returnValue('distancia');
    service.saveComment('room-1', ACTIVITY.emotion, 'happy');
    expect(socketSpy.emit).toHaveBeenCalledWith('saveActivityComment', {
      roomId: 'room-1',
      activityType: ACTIVITY.emotion,
      text: 'happy',
      userId: 'student-42',
      done: false,
      modality: 'distancia',
    });
  });
});
