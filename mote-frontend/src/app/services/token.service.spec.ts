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
    TestBed.configureTestingModule({});
    service = TestBed.inject(TokenService);
    service.removeToken();
    service.removeRefreshToken();
  });

  afterEach(() => {
    service.removeToken();
    service.removeRefreshToken();
  });

  it('saves, decodes, validates future exp, and removes access token cookie', () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const token = buildUnsignedJwt({
      uuid: 'admin-123',
      rol: 'ADMIN_ROLE',
      iat: futureExp - 3600,
      exp: futureExp,
    });

    service.saveToken(token);
    expect(service.getToken()).toBe(token);
    expect(service.isValidToken()).toBeTrue();
    expect(service.decodeToken()?.rol).toBe('ADMIN_ROLE');
    expect(service.decodeToken()?.uuid).toBe('admin-123');

    service.removeToken();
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

  it('saves, validates, and removes refresh token cookie properly', () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const refreshToken = buildUnsignedJwt({
      uuid: 'admin-123',
      rol: 'ADMIN_ROLE',
      iat: futureExp - 3600,
      exp: futureExp,
    });

    service.saveRefreshToken(refreshToken);
    expect(service.getRefreshToken()).toBe(refreshToken);
    expect(service.isValidRefreshToken()).toBeTrue();

    service.removeRefreshToken();
    expect(service.getRefreshToken()).toBeUndefined();
    expect(service.isValidRefreshToken()).toBeFalse();
  });
});
