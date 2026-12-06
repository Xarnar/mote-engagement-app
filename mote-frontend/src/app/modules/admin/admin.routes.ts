import {Routes} from "@angular/router";
import { AppLayoutComponent } from './components/layout/app.layout.component';
import { AdminHomeComponent } from './pages/admin-home/admin-home.component';
import { RoomInfoComponent } from "./pages/room-info/room-info.component";
import { DashboardComponent } from "./pages/dashboard/dashboard.component";
import { SurveyResultsComponent } from "./pages/survey/survey-results/survey-results.component";
import { SurveyComponent } from "./pages/survey/survey.component";
import { LoginComponent } from "./pages/login/login.component";
import { authDashboardGuard } from '../../guards/auth-dashboard.guard';
import { dashboardroleGuard } from '../../guards/dashboardrole.guard';
import {FlashquestionsComponent} from "./pages/flashquestions/flashquestions.component";
import { SessionPlanningComponent } from "./pages/session-planning/session-planning.component";
import { SessionReportComponent } from "./pages/session-report/session-report.component";
import { SessionReportsListComponent } from "./pages/session-reports-list/session-reports-list.component";
export const routes: Routes = [
  {
    path: '',
    redirectTo: 'login',
    pathMatch: 'full'
  },
  {
    path: 'panel',
    canActivate: [authDashboardGuard, dashboardroleGuard],
    loadComponent: () => AppLayoutComponent,
    children: [
      {path: '', data: { breadcrumb: 'home' }, loadComponent: () => AdminHomeComponent},
      { path: 'comments', data: { breadcrumb: 'comentarios' }, loadChildren: () => import('./pages/comments/comments.app.module').then(m => m.CommentsAppModule) },
      { path: 'planning', data: { breadcrumb: 'planificación' }, loadComponent: () => SessionPlanningComponent},
      { path: 'reports', data: { breadcrumb: 'informes de sesión' }, loadComponent: () => SessionReportsListComponent},
      { path: 'sessionReport/:roomId', data: { breadcrumb: 'informe de sesión' }, loadComponent: () => SessionReportComponent},
      { path: 'roomInfo', data: { breadcrumb: 'sala' }, loadComponent: () => RoomInfoComponent},
      { path: 'dashboard', data: { breadcrumb: 'dashboard' }, loadComponent: () => DashboardComponent},
      { path: 'surveyResults', data: { breadcrumb: 'resultados encuesta' }, loadComponent: () => SurveyResultsComponent},
      { path: 'survey', data: { breadcrumb: 'enviar encuesta' }, loadComponent: () => SurveyComponent},
      { path: 'flashquestions', data: { breadcrumb: 'Flashquestions' }, loadComponent: () => FlashquestionsComponent},

    ],
  },
  {
    path: 'login',
    component: LoginComponent
  },
  {
    path: '**',
    redirectTo: 'panel'
  }
];
