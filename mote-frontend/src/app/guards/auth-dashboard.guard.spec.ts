import { TestBed } from '@angular/core/testing';
import { CanActivateFn, Router } from '@angular/router';

import { authDashboardGuard } from './auth-dashboard.guard';
import { TokenService } from '../services/token.service';

describe('authDashboardGuard', () => {
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;
  let routerSpy: jasmine.SpyObj<Router>;

  const executeGuard: CanActivateFn = (...guardParameters) =>
    TestBed.runInInjectionContext(() => authDashboardGuard(...guardParameters));

  beforeEach(() => {
    tokenServiceSpy = jasmine.createSpyObj('TokenService', [
      'isValidToken',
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

  it('allows activation when JWT is valid', () => {
    tokenServiceSpy.isValidToken.and.returnValue(true);
    expect(executeGuard({} as any, {} as any)).toBeTrue();
  });

  it('removes token and redirects to /admin when JWT is invalid', () => {
    tokenServiceSpy.isValidToken.and.returnValue(false);
    expect(executeGuard({} as any, {} as any)).toBeFalse();
    expect(tokenServiceSpy.removeToken).toHaveBeenCalled();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/admin']);
  });
});
