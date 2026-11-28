import { TestBed } from '@angular/core/testing';
import { CanActivateFn, Router } from '@angular/router';

import { roleGuard } from './role.guard';
import { TokenService } from '../services/token.service';

describe('roleGuard', () => {
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;
  let routerSpy: jasmine.SpyObj<Router>;

  const executeGuard: CanActivateFn = (...guardParameters) =>
    TestBed.runInInjectionContext(() => roleGuard(...guardParameters));

  beforeEach(() => {
    tokenServiceSpy = jasmine.createSpyObj('TokenService', [
      'isValidToken',
      'decodeToken',
      'removeToken',
    ]);
    routerSpy = jasmine.createSpyObj('Router', ['navigate']);

    TestBed.configureTestingModule({
      providers: [
        { provide: TokenService, useValue: tokenServiceSpy },
        { provide: Router, useValue: routerSpy },
      ],
    });
  });

  it('allows USER_ROLE with valid JWT', () => {
    tokenServiceSpy.isValidToken.and.returnValue(true);
    tokenServiceSpy.decodeToken.and.returnValue({
      uuid: 'u1',
      rol: 'USER_ROLE',
      iat: 1,
      exp: 9999999999,
    });

    expect(executeGuard({} as any, {} as any)).toBeTrue();
  });

  it('redirects ADMIN_ROLE to /admin/panel', () => {
    tokenServiceSpy.isValidToken.and.returnValue(true);
    tokenServiceSpy.decodeToken.and.returnValue({
      uuid: 'a1',
      rol: 'ADMIN_ROLE',
      iat: 1,
      exp: 9999999999,
    });

    expect(executeGuard({} as any, {} as any)).toBeFalse();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/admin/panel']);
  });
});
