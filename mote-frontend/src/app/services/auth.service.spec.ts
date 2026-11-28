import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';
import { RoomService } from './room.service';
import { ValuemanagerService } from './valuemanager.service';
import { environment } from 'src/environments/environment';

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;
  let roomServiceSpy: jasmine.SpyObj<RoomService>;

  beforeEach(() => {
    tokenServiceSpy = jasmine.createSpyObj('TokenService', [
      'saveToken',
      'decodeToken',
      'removeToken',
    ]);
    roomServiceSpy = jasmine.createSpyObj('RoomService', [
      'setUserId',
      'getRoomCode',
      'studentLeaveRoom',
    ]);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        AuthService,
        ValuemanagerService,
        { provide: TokenService, useValue: tokenServiceSpy },
        { provide: RoomService, useValue: roomServiceSpy },
      ],
    });

    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
    localStorage.clear();
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('posts Google idToken to /auth/login and stores token + userId on success', () => {
    let responseBody: any;
    service.login('google-id-token-xyz').subscribe((res) => {
      responseBody = res;
    });

    const req = httpMock.expectOne(`${environment.baseUrl}/auth/login`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ idToken: 'google-id-token-xyz' });

    req.flush({
      ok: true,
      token: 'jwt-admin-token',
      userId: 'admin-id-1',
      rol: 'ADMIN_ROLE',
    });

    expect(responseBody.ok).toBeTrue();
    expect(tokenServiceSpy.saveToken).toHaveBeenCalledWith('jwt-admin-token');
    expect(roomServiceSpy.setUserId).toHaveBeenCalledWith('admin-id-1');
  });

  it('prioritizes decoded JWT rol claim over tampered localStorage value', () => {
    localStorage.setItem('type-user', 'ADMIN_ROLE');
    tokenServiceSpy.decodeToken.and.returnValue({
      uuid: 'student-1',
      rol: 'USER_ROLE',
      iat: 1000,
      exp: 9999999999,
    });

    expect(service.getUserRole()).toBe('USER_ROLE');
  });
});
