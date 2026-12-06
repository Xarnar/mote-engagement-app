import { TestBed } from '@angular/core/testing';
import { TokenService } from './token.service';

function buildUnsignedJwt(payload: Record<string, unknown>): string {
  const toBase64Url = (obj: Record<string, unknown>) =>
    btoa(JSON.stringify(obj))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

  const header = toBase64Url({ alg: 'HS256', typ: 'JWT' });
  const body = toBase64Url(payload);
  return `${header}.${body}.signature`;
}

describe('TokenService', () => {
  let service: TokenService;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(TokenService);
    service.removeToken();
    service.removeRefreshToken();
  });

  afterEach(() => {
    service.removeToken();
    service.removeRefreshToken();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('saves, decodes, validates future exp, and removes access token in sessionStorage (not localStorage or cookies)', () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const token = buildUnsignedJwt({
      uuid: 'admin-123',
      rol: 'ADMIN_ROLE',
      iat: futureExp - 3600,
      exp: futureExp,
    });

    service.saveToken(token);
    expect(sessionStorage.getItem('token-mote')).toBe(token);
    expect(localStorage.getItem('token-mote')).toBeNull();
    expect(document.cookie).not.toContain('token-mote=');
    expect(service.getToken()).toBe(token);
    expect(service.isValidToken()).toBeTrue();
    expect(service.decodeToken()?.rol).toBe('ADMIN_ROLE');
    expect(service.decodeToken()?.uuid).toBe('admin-123');

    service.removeToken();
    expect(sessionStorage.getItem('token-mote')).toBeNull();
    expect(service.getToken()).toBeUndefined();
    expect(service.isValidToken()).toBeFalse();
  });

  it('returns undefined when sessionStorage entry is cleared externally', () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const token = buildUnsignedJwt({
      uuid: 'stu-1',
      rol: 'USER_ROLE',
      iat: futureExp - 3600,
      exp: futureExp,
    });

    service.saveToken(token);
    sessionStorage.removeItem('token-mote');

    expect(service.getToken()).toBeUndefined();
    expect(service.isValidToken()).toBeFalse();
  });

  it('marks expired or malformed tokens as invalid', () => {
    const pastExp = Math.floor(Date.now() / 1000) - 60;
    const expiredToken = buildUnsignedJwt({
      uuid: 'user-1',
      rol: 'USER_ROLE',
      iat: pastExp - 3600,
      exp: pastExp,
    });

    service.saveToken(expiredToken);
    expect(service.isValidToken()).toBeFalse();

    service.saveToken('not-a-valid-jwt');
    expect(service.decodeToken()).toBeNull();
    expect(service.isValidToken()).toBeFalse();
  });

  it('saves, validates, and removes refresh token in sessionStorage properly', () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const refreshToken = buildUnsignedJwt({
      uuid: 'admin-123',
      rol: 'ADMIN_ROLE',
      iat: futureExp - 3600,
      exp: futureExp,
    });

    service.saveRefreshToken(refreshToken);
    expect(sessionStorage.getItem('refresh-token-mote')).toBe(refreshToken);
    expect(localStorage.getItem('refresh-token-mote')).toBeNull();
    expect(service.getRefreshToken()).toBe(refreshToken);
    expect(service.isValidRefreshToken()).toBeTrue();

    service.removeRefreshToken();
    expect(sessionStorage.getItem('refresh-token-mote')).toBeNull();
    expect(service.getRefreshToken()).toBeUndefined();
    expect(service.isValidRefreshToken()).toBeFalse();
  });
});
