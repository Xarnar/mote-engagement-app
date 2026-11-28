import { AfterViewInit, Component, NgZone, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from 'src/app/services/auth.service';
import { environment } from 'src/environments/environment';
declare var google: any;
//import environment from '../../../../../../environments/environment';
@Component({
  selector: 'app-login-dashboard',
  templateUrl: './login-dashboard.component.html',
  styleUrls: ['./login-dashboard.component.scss'],
  standalone: true,
})
export class LoginDashboardComponent implements OnInit {
  constructor(
    private router: Router,
    private ngZone: NgZone,
    private authService: AuthService
  ) {}
  ngOnInit(): void {
    window.onload = () => {
      this.initializeGoogle();
    }
  }

  handleLogin(response: any) {
    if (response?.credential) {
      this.authService.login(response.credential).subscribe({
        next: () => {
          this.ngZone.run(() => {
            this.authService.setAndStoreUserRole('teacher');
            this.router.navigate(['/dashboard']);
          });
        },
        error: (err) => {
          console.error('Error al iniciar sesión con Google:', err);
        },
      });
    }
  }

  private initializeGoogle() {
    google.accounts.id.initialize({
      client_id: environment.googleClientId,
      callback: (resp: any) => this.handleLogin(resp),
    });

    google.accounts.id.renderButton(document.getElementById('google-btn'), {
      theme: 'filled_blue',
      size: 'large',
      shape: 'rectangle',
      width: 350,
    });
  }
}
