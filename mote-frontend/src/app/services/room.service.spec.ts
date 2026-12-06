import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Subject } from 'rxjs';
import { RoomService } from './room.service';
import { TokenService } from './token.service';
import { SocketService } from './socket.service';
import { NotificationsService } from './notifications.service';
import { environment } from 'src/environments/environment';

describe('RoomService', () => {
  let service: RoomService;
  let httpMock: HttpTestingController;
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;
  let notificationsSpy: jasmine.SpyObj<NotificationsService>;
  let timeOutSubject: Subject<any>;
  let mockSocketService: any;

  beforeEach(() => {
    timeOutSubject = new Subject<any>();
    tokenServiceSpy = jasmine.createSpyObj('TokenService', [
      'getToken',
      'saveToken',
      'decodeToken',
      'removeToken',
      'removeRefreshToken',
    ]);
    notificationsSpy = jasmine.createSpyObj('NotificationsService', [
      'launchNotification',
    ]);

    mockSocketService = {
      emit: jasmine.createSpy('emit'),
      connect: jasmine.createSpy('connect'),
      on: jasmine.createSpy('on').and.callFake((event: string) => {
        if (event === 'timeOut') {
          return timeOutSubject.asObservable();
        }
        return new Subject().asObservable();
      }),
      getSocket: jasmine.createSpy('getSocket').and.returnValue({
        ioSocket: {
          connected: true,
          on: jasmine.createSpy('ioSocketOn'),
        },
      }),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        RoomService,
        { provide: TokenService, useValue: tokenServiceSpy },
        { provide: SocketService, useValue: mockSocketService },
        { provide: NotificationsService, useValue: notificationsSpy },
      ],
    });

    service = TestBed.inject(RoomService);
    httpMock = TestBed.inject(HttpTestingController);
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('creates room via POST /room and stores roomId + roomCode in localStorage', () => {
    service.createRoom('Algoritmos').subscribe();

    const req = httpMock.expectOne(`${environment.baseUrl}/room`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ name: 'Algoritmos' });

    req.flush({
      _id: 'room-id-99',
      name: 'Algoritmos',
      users: [],
      code: 'AL99',
      status: true,
      createdAt: new Date(),
      __v: 0,
    });

    expect(service.getRoomId()).toBe('room-id-99');
    expect(service.getRoomCode()).toBe('AL99');
    expect(service.isRoomCreated()).toBeTrue();
  });

  it('checks room existence via GET /room/:code/exists and persists guest session on ok=true', () => {
    service.checkRoomExists('AL99', 'USER_ROLE').subscribe();

    const req = httpMock.expectOne(`${environment.baseUrl}/room/AL99/exists`);
    expect(req.request.method).toBe('GET');

    req.flush({
      ok: true,
      token: 'guest-jwt-1',
      roomId: 'room-id-99',
      userId: 'guest-user-7',
    });

    expect(tokenServiceSpy.saveToken).toHaveBeenCalledWith('guest-jwt-1');
    expect(service.getRoomId()).toBe('room-id-99');
    expect(service.getUserId()).toBe('guest-user-7');
    expect(service.getRoomCode()).toBe('AL99');
  });

  it('deduplicates joinRoom for same connected room, falls back to JWT uuid, and emits notification on timeOut', () => {
    tokenServiceSpy.getToken.and.returnValue('jwt-student');
    tokenServiceSpy.decodeToken.and.returnValue({
      uuid: 'jwt-fallback-uid',
      rol: 'USER_ROLE',
      iat: 100,
      exp: 9999999999,
    });

    service.joinRoom('AL99');
    service.joinRoom('AL99'); // duplicate while connected -> should not re-emit

    expect(mockSocketService.emit).toHaveBeenCalledTimes(1);
    expect(mockSocketService.emit).toHaveBeenCalledWith('joinRoom', {
      roomCode: 'AL99',
      token: 'jwt-student',
      userId: 'jwt-fallback-uid',
    });

    timeOutSubject.next(900);
    expect(notificationsSpy.launchNotification).toHaveBeenCalledTimes(1);
  });

  it('patches room via PATCH /room/:id sending { name } payload aligned with updateRoomDto', () => {
    service.patchRoom('room-id-99', 'Sistemas Distribuidos').subscribe((room) => {
      expect(room.name).toBe('Sistemas Distribuidos');
    });

    const req = httpMock.expectOne(`${environment.baseUrl}/room/room-id-99`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ name: 'Sistemas Distribuidos' });

    req.flush({
      _id: 'room-id-99',
      name: 'Sistemas Distribuidos',
      users: [],
      code: 'AL99',
      status: true,
      createdAt: new Date(),
      __v: 0,
    });
  });

  it('includes optional modality in joinRoom and re-emits when student switches modality', () => {
    tokenServiceSpy.getToken.and.returnValue('jwt-student');
    service.setUserId('student-1');

    service.joinRoom('AL99', undefined, 'aula');
    service.joinRoom('AL99', undefined, 'aula'); // same room + modality -> deduplicated
    expect(mockSocketService.emit).toHaveBeenCalledTimes(1);
    expect(mockSocketService.emit).toHaveBeenCalledWith('joinRoom', {
      roomCode: 'AL99',
      token: 'jwt-student',
      userId: 'student-1',
      modality: 'aula',
    });

    service.joinRoom('AL99', undefined, 'distancia');
    expect(mockSocketService.emit).toHaveBeenCalledTimes(2);
    expect(mockSocketService.emit).toHaveBeenCalledWith('joinRoom', {
      roomCode: 'AL99',
      token: 'jwt-student',
      userId: 'student-1',
      modality: 'distancia',
    });
    expect(service.getStudentModality()).toBe('distancia');
  });
});
