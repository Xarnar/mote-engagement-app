import { CommonModule } from '@angular/common';
import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { DropdownModule } from 'primeng/dropdown';
import { MessageModule } from 'primeng/message';
import { ProgressSpinnerModule } from 'primeng/progressspinner';
import { RippleModule } from 'primeng/ripple';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import {
  Course,
  SegmentClassification,
  SessionReportSummary,
  formatCourseModalityLabel,
} from 'src/app/interfaces/mote2.interface';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';

type TagSeverity =
  | 'success'
  | 'secondary'
  | 'info'
  | 'warning'
  | 'danger'
  | 'contrast';

interface CourseFilterOption {
  label: string;
  value: string;
  code: string;
  modality: string | null;
}

@Component({
  selector: 'app-session-reports-list',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    ButtonModule,
    DropdownModule,
    MessageModule,
    ProgressSpinnerModule,
    RippleModule,
    TableModule,
    TagModule,
    TooltipModule,
  ],
  templateUrl: './session-reports-list.component.html',
  styleUrl: './session-reports-list.component.scss',
})
export class SessionReportsListComponent implements OnInit {
  private readonly mote2Service = inject(Mote2SessionService);
  private readonly destroyRef = inject(DestroyRef);

  readonly courses = signal<Course[]>([]);
  readonly reports = signal<SessionReportSummary[]>([]);
  readonly selectedCourseId = signal<string>('');
  readonly loadingCourses = signal<boolean>(true);
  readonly loadingReports = signal<boolean>(true);
  readonly errorMessage = signal<string>('');

  readonly courseFilterOptions = computed<CourseFilterOption[]>(() => {
    const base: CourseFilterOption = {
      label: 'Todos los cursos',
      value: '',
      code: '',
      modality: null,
    };
    const mapped = this.courses().map((course) => ({
      label: course.code ? `${course.code} — ${course.name}` : course.name,
      value: course._id,
      code: course.code || '',
      modality: course.modality || null,
    }));
    return [base, ...mapped];
  });

  readonly kpiSummary = computed(() => {
    const list = this.reports();
    const total = list.length;
    const withAlerts = list.filter((r) => r.overallStatus === 'atencion_sugerida').length;
    const withoutAlerts = list.filter((r) => r.overallStatus === 'sin_alertas').length;
    const insufficient = list.filter((r) => r.overallStatus === 'datos_insuficientes').length;
    const totalResponses = list.reduce((sum, r) => sum + (r.totalQuickResponses || 0), 0);
    return {
      total,
      withAlerts,
      withoutAlerts,
      insufficient,
      totalResponses,
    };
  });

  readonly hasActiveFilter = computed(() => Boolean(this.selectedCourseId()));

  ngOnInit(): void {
    this.loadCourses();
    this.loadReports();
  }

  loadCourses(): void {
    this.loadingCourses.set(true);
    this.mote2Service
      .getCourses()
      .pipe(
        catchError(() => of([] as Course[])),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((list) => {
        this.courses.set(Array.isArray(list) ? list : []);
        this.loadingCourses.set(false);
      });
  }

  loadReports(): void {
    this.loadingReports.set(true);
    this.errorMessage.set('');
    const courseFilter = this.selectedCourseId() || undefined;

    this.mote2Service
      .getSessionReports(courseFilter)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          this.reports.set(Array.isArray(list) ? list : []);
          this.loadingReports.set(false);
        },
        error: () => {
          this.reports.set([]);
          this.loadingReports.set(false);
          this.errorMessage.set(
            'No se pudieron cargar los informes de sesiones cerradas. Intenta nuevamente.'
          );
        },
      });
  }

  onCourseFilterChange(courseId: string | null): void {
    this.selectedCourseId.set((courseId || '').trim());
    this.loadReports();
  }

  clearFilter(): void {
    if (!this.selectedCourseId()) {
      return;
    }
    this.selectedCourseId.set('');
    this.loadReports();
  }

  refreshAll(): void {
    this.loadCourses();
    this.loadReports();
  }

  getStatusLabel(status: SegmentClassification): string {
    switch (status) {
      case 'atencion_sugerida':
        return 'Atención sugerida';
      case 'sin_alertas':
        return 'Sin alertas';
      default:
        return 'Datos insuficientes';
    }
  }

  getStatusSeverity(status: SegmentClassification): TagSeverity {
    switch (status) {
      case 'atencion_sugerida':
        return 'danger';
      case 'sin_alertas':
        return 'success';
      default:
        return 'secondary';
    }
  }

  formatModality(modality: string | null | undefined): string {
    return formatCourseModalityLabel(modality);
  }

  formatRatePct(rate: number | null | undefined): string {
    if (rate === null || rate === undefined || Number.isNaN(rate)) {
      return '—';
    }
    return `${(rate * 100).toFixed(1)}%`;
  }
}
