import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { TokenService } from '../services/token.service';

export const dashboardroleGuard: CanActivateFn = () => {
  const tokenService = inject(TokenService);
  const router = inject(Router);

  if (!tokenService.isValidToken()) {
    tokenService.removeToken();
    router.navigate(['/admin']);
    return false;
  }

  const payload = tokenService.decodeToken();
  const role = payload?.rol;

  if (role === 'USER_ROLE') {
    router.navigate(['/student/home']);
    return false;
  }

  if (role !== 'ADMIN_ROLE') {
    router.navigate(['/admin']);
    return false;
  }

  return true;
};
