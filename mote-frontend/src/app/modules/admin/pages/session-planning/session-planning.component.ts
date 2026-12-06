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
import {
  FormArray,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, of, switchMap } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { DividerModule } from 'primeng/divider';
import { DropdownModule } from 'primeng/dropdown';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { RippleModule } from 'primeng/ripple';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import {
  COURSE_MODALITY_OPTIONS,
  Course,
  CourseHistory,
  CourseModality,
  CreateSessionPlanDto,
  SEGMENT_TYPE_OPTIONS,
  SegmentType,
  SessionSegmentInput,
  formatCourseModalityLabel,
} from 'src/app/interfaces/mote2.interface';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';
import { RoomService } from 'src/app/services/room.service';

@Component({
  selector: 'app-session-planning',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    ButtonModule,
    CheckboxModule,
    DialogModule,
    DividerModule,
    DropdownModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    RippleModule,
    SelectButtonModule,
    TagModule,
    TooltipModule,
  ],
  templateUrl: './session-planning.component.html',
  styleUrl: './session-planning.component.scss',
})
export class SessionPlanningComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly mote2Service = inject(Mote2SessionService);
  private readonly roomService = inject(RoomService);

  readonly segmentTypeOptions = SEGMENT_TYPE_OPTIONS;
  readonly modalityOptions = COURSE_MODALITY_OPTIONS;

  readonly courses = signal<Course[]>([]);
  readonly loadingCourses = signal<boolean>(false);
  readonly courseHistory = signal<CourseHistory | null>(null);
  readonly loadingHistory = signal<boolean>(false);
  readonly savingPlan = signal<boolean>(false);
  readonly creatingCourse = signal<boolean>(false);
  readonly showNewCourseDialog = signal<boolean>(false);
  readonly errorMessage = signal<string>('');
  readonly successMessage = signal<string>('');
  readonly newCourseError = signal<string>('');

  readonly selectedCourseId = signal<string>('');
  readonly selectedCourse = computed(
    () => this.courses().find((c) => c._id === this.selectedCourseId()) ?? null
  );

  readonly planForm: FormGroup = this.fb.group({
    courseId: ['', [Validators.required]],
    roomName: ['', [Validators.required, Validators.maxLength(100)]],
    segments: this.fb.array([this.createSegmentGroup('Introducción y objetivos', 'exposicion', 10)]),
  });

  readonly newCourseForm: FormGroup = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(150)]],
    code: ['', [Validators.maxLength(50)]],
    modality: ['online' as CourseModality, [Validators.required]],
  });

  ngOnInit(): void {
    this.planForm
      .get('courseId')
      ?.valueChanges.pipe(
        switchMap((courseId: string) => {
          this.selectedCourseId.set(courseId || '');
          if (!courseId) {
            this.courseHistory.set(null);
            return of(null);
          }
          this.loadingHistory.set(true);
          return this.mote2Service.getCourseHistory(courseId).pipe(
            catchError(() => of(null))
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((history) => {
        this.loadingHistory.set(false);
        this.courseHistory.set(history);
      });

    this.loadCourses();
  }

  get segmentsArray(): FormArray<FormGroup> {
    return this.planForm.get('segments') as FormArray<FormGroup>;
  }

  get totalPlannedMinutes(): number {
    return this.segmentsArray.controls.reduce((sum, group) => {
      const value = Number(group.get('plannedDurationMin')?.value || 0);
      return sum + (Number.isFinite(value) && value > 0 ? value : 0);
    }, 0);
  }

  get anticipatedDifficultyCount(): number {
    return this.segmentsArray.controls.filter((group) =>
      Boolean(group.get('anticipatedDifficulty')?.value)
    ).length;
  }

  get activeRoomCode(): string {
    return this.roomService.getRoomCode() || '';
  }

  formatModality(modality: string | undefined | null): string {
    return formatCourseModalityLabel(modality);
  }

  formatPercent(rate: number | null | undefined): string {
    if (rate === null || rate === undefined || Number.isNaN(rate)) {
      return '—';
    }
    return `${(rate * 100).toFixed(1)}%`;
  }

  formatCourseOptionLabel(course: Course): string {
    return course.code ? `${course.code} — ${course.name}` : course.name;
  }

  loadCourses(): void {
    this.loadingCourses.set(true);
    this.errorMessage.set('');
    this.mote2Service
      .getCourses(true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (courses) => {
          this.loadingCourses.set(false);
          this.courses.set(courses);
          if (courses.length > 0 && !this.planForm.get('courseId')?.value) {
            this.planForm.get('courseId')?.setValue(courses[0]._id);
          }
        },
        error: () => {
          this.loadingCourses.set(false);
          this.errorMessage.set(
            'No se pudieron cargar tus cursos. Verifica la conexión e intenta nuevamente.'
          );
        },
      });
  }

  createSegmentGroup(
    title = '',
    type: SegmentType = 'exposicion',
    plannedDurationMin = 15,
    objective = '',
    anticipatedDifficulty = false
  ): FormGroup {
    return this.fb.group({
      title: [title, [Validators.required, Validators.maxLength(200)]],
      type: [type, [Validators.required]],
      plannedDurationMin: [
        plannedDurationMin,
        [Validators.required, Validators.min(1), Validators.max(300)],
      ],
      objective: [objective, [Validators.maxLength(500)]],
      anticipatedDifficulty: [anticipatedDifficulty],
    });
  }

  addSegment(): void {
    this.segmentsArray.push(this.createSegmentGroup('', 'actividad', 15));
  }

  removeSegment(index: number): void {
    if (this.segmentsArray.length <= 1) {
      return;
    }
    this.segmentsArray.removeAt(index);
  }

  moveSegmentUp(index: number): void {
    if (index <= 0) {
      return;
    }
    const control = this.segmentsArray.at(index);
    this.segmentsArray.removeAt(index);
    this.segmentsArray.insert(index - 1, control);
  }

  moveSegmentDown(index: number): void {
    if (index >= this.segmentsArray.length - 1) {
      return;
    }
    const control = this.segmentsArray.at(index);
    this.segmentsArray.removeAt(index);
    this.segmentsArray.insert(index + 1, control);
  }

  openNewCourseDialog(): void {
    this.newCourseError.set('');
    this.newCourseForm.reset({
      name: '',
      code: '',
      modality: 'online',
    });
    this.showNewCourseDialog.set(true);
  }

  closeNewCourseDialog(): void {
    this.showNewCourseDialog.set(false);
  }

  submitNewCourse(): void {
    if (this.newCourseForm.invalid) {
      this.newCourseForm.markAllAsTouched();
      return;
    }
    const raw = this.newCourseForm.getRawValue();
    const name = String(raw.name || '').trim();
    const code = String(raw.code || '').trim();
    const modality = raw.modality as CourseModality;

    if (!name) {
      this.newCourseForm.get('name')?.setErrors({ required: true });
      return;
    }

    this.creatingCourse.set(true);
    this.newCourseError.set('');
    this.mote2Service
      .createCourse({
        name,
        code: code || undefined,
        modality,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.creatingCourse.set(false);
          this.courses.update((list) => [created, ...list]);
          this.planForm.get('courseId')?.setValue(created._id);
          this.showNewCourseDialog.set(false);
          this.successMessage.set(`Curso "${created.name}" creado correctamente.`);
        },
        error: () => {
          this.creatingCourse.set(false);
          this.newCourseError.set(
            'No se pudo crear el curso. Revisa los datos e intenta nuevamente.'
          );
        },
      });
  }

  saveSessionPlan(destination: 'roomInfo' | 'dashboard' = 'roomInfo'): void {
    this.errorMessage.set('');
    this.successMessage.set('');

    if (this.planForm.invalid || this.segmentsArray.length === 0) {
      this.planForm.markAllAsTouched();
      this.errorMessage.set(
        'Completa el curso, el nombre de la sesión y los campos obligatorios de cada segmento.'
      );
      return;
    }

    const raw = this.planForm.getRawValue();
    const roomName = String(raw.roomName || '').trim();
    if (!roomName) {
      this.planForm.get('roomName')?.setErrors({ required: true });
      return;
    }

    const segments: SessionSegmentInput[] = (raw.segments as any[]).map(
      (seg, idx) => ({
        order: idx,
        title: String(seg.title || '').trim(),
        type: seg.type as SegmentType,
        plannedDurationMin: Number(seg.plannedDurationMin),
        objective: String(seg.objective || '').trim(),
        anticipatedDifficulty: Boolean(seg.anticipatedDifficulty),
      })
    );

    if (segments.some((seg) => !seg.title || seg.plannedDurationMin <= 0)) {
      this.errorMessage.set(
        'Cada segmento debe tener un título válido y una duración mayor a 0 minutos.'
      );
      return;
    }

    const payload: CreateSessionPlanDto = {
      courseId: raw.courseId,
      roomName,
      segments,
    };

    this.savingPlan.set(true);
    this.mote2Service
      .createSessionPlan(payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ room, sessionPlan }) => {
          this.savingPlan.set(false);
          this.roomService.setRoomId(room._id);
          this.roomService.setRoomCode(room.code);
          this.mote2Service.setActivePlan(sessionPlan);
          this.roomService.joinRoom(room.code);
          this.router.navigate(['/admin/panel', destination]);
        },
        error: (err) => {
          this.savingPlan.set(false);
          const apiMsg = err?.error?.message;
          this.errorMessage.set(
            apiMsg
              ? `No se pudo guardar la planificación: ${apiMsg}`
              : 'No se pudo crear la sala y la planificación. Intenta nuevamente.'
          );
        },
      });
  }
}
