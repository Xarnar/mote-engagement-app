import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, catchError, of, tap } from 'rxjs';
import { environment } from 'src/environments/environment';
import {
  Course,
  CourseHistory,
  CreateCourseDto,
  CreateSessionPlanDto,
  CreateSessionPlanResponse,
  OpenQuickPollEvent,
  QuickPollProgressEvent,
  SegmentChangedEvent,
  SessionPlan,
  SessionReport,
  SessionReportSummary,
  StudentModality,
} from '../interfaces/mote2.interface';
import { SocketService } from './socket.service';
import { RoomService } from './room.service';

@Injectable({
  providedIn: 'root',
})
export class Mote2SessionService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly http = inject(HttpClient);
  private readonly socketService = inject(SocketService);
  private readonly roomService = inject(RoomService);
  private readonly apiUrl = environment.baseUrl;

  readonly activePlan = signal<SessionPlan | null>(null);
  readonly quickPollProgress = signal<QuickPollProgressEvent | null>(null);
  readonly activeQuickPollSegmentIndex = signal<number | null>(null);
  readonly pendingQuickPoll = signal<OpenQuickPollEvent | null>(null);
  readonly studentModality = signal<StudentModality | null>(
    this.roomService.getStudentModality()
  );
  readonly lastEndedReport = signal<SessionReport | null>(null);

  readonly currentSegment = computed(() => {
    const plan = this.activePlan();
    if (!plan || plan.currentSegmentIndex < 0) {
      return null;
    }
    return plan.segments[plan.currentSegmentIndex] ?? null;
  });

  readonly hasActivePlan = computed(() => {
    const plan = this.activePlan();
    return Boolean(plan && Array.isArray(plan.segments) && plan.segments.length > 0);
  });

  private loadingRoomId: string | null = null;
  private checkedMissingRoomId: string | null = null;

  constructor() {
    this.socketService
      .onSegmentChanged()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event: SegmentChangedEvent) => {
        this.applySegmentChanged(event);
      });

    this.socketService
      .onQuickPollProgress()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((progress: QuickPollProgressEvent) => {
        const currentRoomId = this.activePlan()?.roomId || this.roomService.getRoomId();
        if (!currentRoomId || String(progress.roomId) === String(currentRoomId)) {
          this.quickPollProgress.set(progress);
          this.activeQuickPollSegmentIndex.set(progress.segmentIndex);
        }
      });

    this.socketService
      .onOpenQuickPoll()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((pollEvent: OpenQuickPollEvent) => {
        const currentRoomId = this.roomService.getRoomId();
        if (!currentRoomId || String(pollEvent.roomId) === String(currentRoomId)) {
          this.pendingQuickPoll.set(pollEvent);
        }
      });
  }

  // --- REST API ---

  getCourses(active?: boolean): Observable<Course[]> {
    let params = new HttpParams();
    if (typeof active === 'boolean') {
      params = params.set('active', String(active));
    }
    return this.http.get<Course[]>(`${this.apiUrl}/courses`, { params });
  }

  createCourse(dto: CreateCourseDto): Observable<Course> {
    return this.http.post<Course>(`${this.apiUrl}/courses`, dto);
  }

  getCourseHistory(courseId: string): Observable<CourseHistory> {
    return this.http.get<CourseHistory>(
      `${this.apiUrl}/courses/${encodeURIComponent(courseId)}/history`
    );
  }

  createSessionPlan(dto: CreateSessionPlanDto): Observable<CreateSessionPlanResponse> {
    return this.http
      .post<CreateSessionPlanResponse>(`${this.apiUrl}/session-plans`, dto)
      .pipe(
        tap((response) => {
          if (response?.sessionPlan) {
            this.checkedMissingRoomId = null;
            this.setActivePlan(response.sessionPlan);
          }
        })
      );
  }

  getSessionPlanByRoom(roomId: string): Observable<SessionPlan> {
    return this.http.get<SessionPlan>(
      `${this.apiUrl}/session-plans/room/${encodeURIComponent(roomId)}`
    );
  }

  getSessionReports(courseId?: string): Observable<SessionReportSummary[]> {
    let params = new HttpParams();
    if (courseId && courseId.trim()) {
      params = params.set('courseId', courseId.trim());
    }
    return this.http.get<SessionReportSummary[]>(`${this.apiUrl}/session-reports`, {
      params,
    });
  }

  getSessionReportByRoom(roomId: string): Observable<SessionReport> {
    return this.http.get<SessionReport>(
      `${this.apiUrl}/session-reports/room/${encodeURIComponent(roomId)}`
    );
  }

  updateSessionReportFeedback(
    roomId: string,
    teacherModifiedNextPlan: boolean
  ): Observable<SessionReport> {
    return this.http.patch<SessionReport>(
      `${this.apiUrl}/session-reports/room/${encodeURIComponent(roomId)}/feedback`,
      { teacherModifiedNextPlan }
    );
  }

  // --- Shared Reactive State ---

  ensureSessionPlanLoaded(roomId: string, force = false): Observable<SessionPlan | null> {
    if (!roomId) {
      this.activePlan.set(null);
      return of(null);
    }

    const current = this.activePlan();
    if (!force && current && String(current.roomId) === String(roomId)) {
      return of(current);
    }

    if (!force && (this.loadingRoomId === roomId || this.checkedMissingRoomId === roomId)) {
      return of(current && String(current.roomId) === String(roomId) ? current : null);
    }

    this.loadingRoomId = roomId;
    return this.getSessionPlanByRoom(roomId).pipe(
      tap((plan) => {
        this.loadingRoomId = null;
        this.checkedMissingRoomId = null;
        this.activePlan.set(plan);
      }),
      catchError(() => {
        this.loadingRoomId = null;
        this.checkedMissingRoomId = roomId;
        if (this.activePlan()?.roomId !== roomId) {
          this.activePlan.set(null);
        }
        return of(null);
      })
    );
  }

  setActivePlan(plan: SessionPlan | null): void {
    this.activePlan.set(plan);
    this.quickPollProgress.set(null);
    this.activeQuickPollSegmentIndex.set(null);
    if (plan?.roomId) {
      this.checkedMissingRoomId = null;
    }
  }

  markQuickPollTriggered(segmentIndex: number): void {
    this.activeQuickPollSegmentIndex.set(segmentIndex);
    const existing = this.quickPollProgress();
    if (!existing || existing.segmentIndex !== segmentIndex) {
      this.quickPollProgress.set({
        roomId: this.activePlan()?.roomId || this.roomService.getRoomId(),
        segmentIndex,
        respondedCount: 0,
        connectedCount: existing?.connectedCount ?? 0,
        incomprehensionCount: 0,
        negativeAffectCount: 0,
        byModality: { aula: 0, distancia: 0, no_especificado: 0 },
      });
    }
  }

  setStudentModality(modality: StudentModality): void {
    this.roomService.setStudentModality(modality);
    this.studentModality.set(modality);
  }

  getEffectiveStudentModality(): StudentModality {
    return this.studentModality() ?? this.roomService.getStudentModality() ?? 'no_especificado';
  }

  syncStudentModalityFromSession(): void {
    this.studentModality.set(this.roomService.getStudentModality());
  }

  dismissQuickPoll(): void {
    this.pendingQuickPoll.set(null);
  }

  clearSessionState(): void {
    this.activePlan.set(null);
    this.quickPollProgress.set(null);
    this.activeQuickPollSegmentIndex.set(null);
    this.pendingQuickPoll.set(null);
    this.loadingRoomId = null;
    this.checkedMissingRoomId = null;
  }

  clearStudentState(): void {
    this.clearSessionState();
    this.roomService.clearStudentModality();
    this.studentModality.set(null);
  }

  private applySegmentChanged(event: SegmentChangedEvent): void {
    if (!event) {
      return;
    }
    const existing = this.activePlan();
    const currentRoomId = existing?.roomId || this.roomService.getRoomId();
    if (currentRoomId && event.roomId && String(event.roomId) !== String(currentRoomId)) {
      return;
    }

    const previousIndex = existing?.currentSegmentIndex;
    if (existing) {
      this.activePlan.set({
        ...existing,
        currentSegmentIndex: event.currentSegmentIndex,
        segments: Array.isArray(event.segments) ? event.segments : existing.segments,
      });
    } else if (Array.isArray(event.segments) && event.segments.length > 0) {
      this.activePlan.set({
        _id: '',
        roomId: event.roomId,
        courseId: '',
        teacherId: '',
        segments: event.segments,
        currentSegmentIndex: event.currentSegmentIndex,
        createdAt: new Date().toISOString(),
      });
    }

    if (previousIndex !== event.currentSegmentIndex) {
      this.quickPollProgress.set(null);
      this.activeQuickPollSegmentIndex.set(null);
    }
  }
}
