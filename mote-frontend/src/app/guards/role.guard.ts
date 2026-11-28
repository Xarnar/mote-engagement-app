import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { TokenService } from '../services/token.service';

export const roleGuard: CanActivateFn = () => {
  const tokenService = inject(TokenService);
  const router = inject(Router);

  if (!tokenService.isValidToken()) {
    tokenService.removeToken();
    router.navigate(['/auth/login']);
    return false;
  }

  const payload = tokenService.decodeToken();
  const role = payload?.rol;

  if (role === 'ADMIN_ROLE') {
    router.navigate(['/admin/panel']);
    return false;
  }

  if (role !== 'USER_ROLE') {
    router.navigate(['/auth/login']);
    return false;
  }

  return true;
};
