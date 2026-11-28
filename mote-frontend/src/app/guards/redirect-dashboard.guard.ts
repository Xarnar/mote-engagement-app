import { CanActivateFn, Router } from '@angular/router';
import { TokenService } from '../services/token.service';
import { inject } from '@angular/core';

export const redirectDashboardGuard: CanActivateFn = () => {
  const tokenService = inject(TokenService);
  if (tokenService.isValidToken()) {
    const payload = tokenService.decodeToken();
    const router = inject(Router);
    if (payload?.rol === 'ADMIN_ROLE') {
      router.navigate(['/admin/panel']);
      return false;
    }
    router.navigate(['/student/home']);
    return false;
  }
  return true;
};
