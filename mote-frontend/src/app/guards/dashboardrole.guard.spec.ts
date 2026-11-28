import { TestBed } from '@angular/core/testing';
import { CanActivateFn, Router } from '@angular/router';

import { dashboardroleGuard } from './dashboardrole.guard';
import { TokenService } from '../services/token.service';

describe('dashboardroleGuard', () => {
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;
  let routerSpy: jasmine.SpyObj<Router>;

  const executeGuard: CanActivateFn = (...guardParameters) =>
    TestBed.runInInjectionContext(() => dashboardroleGuard(...guardParameters));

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
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('allows ADMIN_ROLE with valid JWT', () => {
    tokenServiceSpy.isValidToken.and.returnValue(true);
    tokenServiceSpy.decodeToken.and.returnValue({
      uuid: 'admin-1',
      rol: 'ADMIN_ROLE',
      iat: 1,
      exp: 9999999999,
    });

    expect(executeGuard({} as any, {} as any)).toBeTrue();
  });

  it('blocks USER_ROLE even if localStorage type-user was tampered to ADMIN_ROLE', () => {
    localStorage.setItem('type-user', 'ADMIN_ROLE');
    tokenServiceSpy.isValidToken.and.returnValue(true);
    tokenServiceSpy.decodeToken.and.returnValue({
      uuid: 'student-1',
      rol: 'USER_ROLE',
      iat: 1,
      exp: 9999999999,
    });

    expect(executeGuard({} as any, {} as any)).toBeFalse();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/student/home']);
  });
});
