import { TestBed } from '@angular/core/testing';
import { CanActivateFn, Router } from '@angular/router';

import { authGuard } from './auth.guard';
import { TokenService } from '../services/token.service';

describe('authGuard', () => {
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;
  let routerSpy: jasmine.SpyObj<Router>;

  const executeGuard: CanActivateFn = (...guardParameters) =>
    TestBed.runInInjectionContext(() => authGuard(...guardParameters));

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
    expect(routerSpy.navigate).not.toHaveBeenCalled();
  });

  it('removes token and redirects to /auth/login when JWT is invalid', () => {
    tokenServiceSpy.isValidToken.and.returnValue(false);
    expect(executeGuard({} as any, {} as any)).toBeFalse();
    expect(tokenServiceSpy.removeToken).toHaveBeenCalled();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/auth/login']);
  });
});
