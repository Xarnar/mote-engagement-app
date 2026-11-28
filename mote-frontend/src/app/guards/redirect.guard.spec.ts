import { TestBed } from '@angular/core/testing';
import { CanActivateFn, Router } from '@angular/router';

import { redirectGuard } from './redirect.guard';
import { TokenService } from '../services/token.service';

describe('redirectGuard', () => {
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;
  let routerSpy: jasmine.SpyObj<Router>;

  const executeGuard: CanActivateFn = (...guardParameters) =>
    TestBed.runInInjectionContext(() => redirectGuard(...guardParameters));

  beforeEach(() => {
    tokenServiceSpy = jasmine.createSpyObj('TokenService', [
      'isValidToken',
      'decodeToken',
    ]);
    routerSpy = jasmine.createSpyObj('Router', ['navigate']);

    TestBed.configureTestingModule({
      providers: [
        { provide: TokenService, useValue: tokenServiceSpy },
        { provide: Router, useValue: routerSpy },
      ],
    });
  });

  it('allows access to login route when user has no valid token', () => {
    tokenServiceSpy.isValidToken.and.returnValue(false);
    expect(executeGuard({} as any, {} as any)).toBeTrue();
  });

  it('redirects authenticated USER_ROLE to /student/home and ADMIN_ROLE to /admin/panel', () => {
    tokenServiceSpy.isValidToken.and.returnValue(true);
    tokenServiceSpy.decodeToken.and.returnValue({
      uuid: 'u1',
      rol: 'USER_ROLE',
      iat: 1,
      exp: 9999999999,
    });
    expect(executeGuard({} as any, {} as any)).toBeFalse();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/student/home']);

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
