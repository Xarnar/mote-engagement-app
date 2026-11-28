import { CanActivateFn, Router } from '@angular/router';
import { TokenService } from '../services/token.service';
import { inject } from '@angular/core';

export const authDashboardGuard: CanActivateFn = () => {
  const tokenService = inject(TokenService);
  if (!tokenService.isValidToken()) {
    tokenService.removeToken();
    inject(Router).navigate(['/admin']);
    return false;
  }

  return true;
};
