import { CommonModule } from '@angular/common';
import {
  Component,
  DestroyRef,
  Input,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { interval } from 'rxjs';
import { ConfirmationService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ProgressBarModule } from 'primeng/progressbar';
import { RippleModule } from 'primeng/ripple';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { formatSegmentTypeLabel } from 'src/app/interfaces/mote2.interface';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';
import { RoomService } from 'src/app/services/room.service';
import { SocketService } from 'src/app/services/socket.service';
import { TokenService } from 'src/app/services/token.service';

@Component({
  selector: 'app-segment-control-banner',
  standalone: true,
  imports: [
    CommonModule,
    ButtonModule,
    ConfirmDialogModule,
    ProgressBarModule,
    RippleModule,
    TagModule,
    TooltipModule,
  ],
  providers: [ConfirmationService],
  templateUrl: './segment-control-banner.component.html',
  styleUrl: './segment-control-banner.component.scss',
})
export class SegmentControlBannerComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly mote2Service = inject(Mote2SessionService);
  private readonly roomService = inject(RoomService);
  private readonly socketService = inject(SocketService);
  private readonly tokenService = inject(TokenService);

  @Input() compact = false;

  readonly plan = this.mote2Service.activePlan;
  readonly currentSegment = this.mote2Service.currentSegment;
  readonly quickPollProgress = this.mote2Service.quickPollProgress;
  readonly activeQuickPollSegmentIndex =
    this.mote2Service.activeQuickPollSegmentIndex;

  readonly nowMs = signal<number>(Date.now());
  readonly isEndingSession = signal<boolean>(false);
  readonly pollNotice = signal<string>('');
  readonly errorNotice = signal<string>('');

  private pollNoticeTimer?: ReturnType<typeof setTimeout>;
  private navigatedReportRoomId: string | null = null;

  readonly isBeforeStart = computed(() => {
    const p = this.plan();
    return Boolean(p && p.segments.length > 0 && p.currentSegmentIndex < 0);
  });

  readonly hasNextSegment = computed(() => {
    const p = this.plan();
    return Boolean(
      p &&
        p.currentSegmentIndex >= 0 &&
        p.currentSegmentIndex < p.segments.length - 1
    );
  });

  readonly isLastSegment = computed(() => {
    const p = this.plan();
    return Boolean(
      p && p.segments.length > 0 && p.currentSegmentIndex === p.segments.length - 1
    );
  });

  readonly elapsedSeconds = computed(() => {
    const seg = this.currentSegment();
    if (!seg?.startedAt) {
      return 0;
    }
    const startedMs = new Date(seg.startedAt).getTime();
    if (Number.isNaN(startedMs)) {
      return 0;
    }
    return Math.max(0, Math.floor((this.nowMs() - startedMs) / 1000));
  });

  readonly elapsedFormatted = computed(() => {
    const total = this.elapsedSeconds();
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return hours > 0
      ? `${hours}:${pad(minutes)}:${pad(seconds)}`
      : `${pad(minutes)}:${pad(seconds)}`;
  });

  readonly durationProgressPct = computed(() => {
    const seg = this.currentSegment();
    const plannedMin = seg?.plannedDurationMin ?? 0;
    if (!plannedMin || plannedMin <= 0) {
      return 0;
    }
    return Math.min(
      100,
      Math.round((this.elapsedSeconds() / (plannedMin * 60)) * 100)
    );
  });

  readonly timeStatus = computed<'normal' | 'warning' | 'overtime'>(() => {
    const seg = this.currentSegment();
    const plannedSec = (seg?.plannedDurationMin ?? 0) * 60;
    if (!plannedSec || plannedSec <= 0) {
      return 'normal';
    }
    const elapsed = this.elapsedSeconds();
    if (elapsed > plannedSec) {
      return 'overtime';
    }
    if (elapsed >= plannedSec * 0.85) {
      return 'warning';
    }
    return 'normal';
  });

  readonly currentSegmentProgress = computed(() => {
    const progress = this.quickPollProgress();
    const activeIdx = this.plan()?.currentSegmentIndex ?? -1;
    if (!progress || activeIdx < 0 || progress.segmentIndex !== activeIdx) {
      return null;
    }
    return progress;
  });

  readonly isQuickPollActive = computed(() => {
    const activeIdx = this.plan()?.currentSegmentIndex ?? -1;
    return activeIdx >= 0 && this.activeQuickPollSegmentIndex() === activeIdx;
  });

  readonly responseRatePct = computed(() => {
    const prog = this.currentSegmentProgress();
    if (!prog || prog.connectedCount <= 0) {
      return null;
    }
    return Math.min(100, Math.round((prog.respondedCount / prog.connectedCount) * 100));
  });

  ngOnInit(): void {
    const roomId = this.roomService.getRoomId();
    if (roomId) {
      this.mote2Service
        .ensureSessionPlanLoaded(roomId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe();
    }

    interval(1000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.currentSegment()?.startedAt) {
          this.nowMs.set(Date.now());
        }
      });

    this.socketService
      .onSessionEnded()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => {
        if (!event?.roomId) {
          return;
        }
        const activeRoomId = this.plan()?.roomId || this.roomService.getRoomId();
        if (activeRoomId && String(event.roomId) !== String(activeRoomId)) {
          return;
        }
        if (this.navigatedReportRoomId === event.roomId) {
          return;
        }
        this.navigatedReportRoomId = event.roomId;
        this.isEndingSession.set(false);
        this.errorNotice.set('');
        if (event.report) {
          this.mote2Service.lastEndedReport.set(event.report);
        }
        this.roomService.clearAdminRoomState();
        this.mote2Service.clearSessionState();
        this.router.navigate(['/admin/panel/sessionReport', event.roomId]);
      });

    this.socketService
      .onError()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((msg) => {
        if (this.isEndingSession()) {
          this.isEndingSession.set(false);
        }
        if (typeof msg === 'string' && msg.trim()) {
          this.errorNotice.set(msg);
        }
      });

    this.destroyRef.onDestroy(() => {
      if (this.pollNoticeTimer) {
        clearTimeout(this.pollNoticeTimer);
      }
    });
  }

  get roomCode(): string {
    return this.roomService.getRoomCode() || '';
  }

  formatType(type: string | undefined | null): string {
    return formatSegmentTypeLabel(type);
  }

  startFirstSegment(): void {
    const p = this.plan();
    if (!p) {
      return;
    }
    this.errorNotice.set('');
    this.ensureAdminSocketJoined();
    this.socketService.startSegment({
      roomId: p.roomId,
      roomCode: this.roomCode || undefined,
      segmentIndex: 0,
      token: this.tokenService.getToken(),
    });
  }

  advanceNextSegment(): void {
    const p = this.plan();
    if (!p || !this.hasNextSegment()) {
      return;
    }
    this.errorNotice.set('');
    this.ensureAdminSocketJoined();
    this.socketService.nextSegment({
      roomId: p.roomId,
      roomCode: this.roomCode || undefined,
      token: this.tokenService.getToken(),
    });
  }

  launchQuickPoll(): void {
    const p = this.plan();
    const seg = this.currentSegment();
    if (!p || !seg || p.currentSegmentIndex < 0) {
      return;
    }
    this.errorNotice.set('');
    this.ensureAdminSocketJoined();
    this.socketService.triggerQuickPoll({
      roomId: p.roomId,
      roomCode: this.roomCode || undefined,
      segmentIndex: p.currentSegmentIndex,
      segmentTitle: seg.title,
      token: this.tokenService.getToken(),
    });
    this.mote2Service.markQuickPollTriggered(p.currentSegmentIndex);
    this.pollNotice.set('Consulta rápida enviada');
    if (this.pollNoticeTimer) {
      clearTimeout(this.pollNoticeTimer);
    }
    this.pollNoticeTimer = setTimeout(() => {
      this.pollNotice.set('');
    }, 3000);
  }

  confirmEndSession(): void {
    const p = this.plan();
    if (!p || this.isEndingSession()) {
      return;
    }
    this.confirmationService.confirm({
      key: 'mote2EndSession',
      header: 'Finalizar sesión y generar informe',
      message:
        'Se cerrará el segmento activo, finalizará la sala para los estudiantes y se calculará el informe post-sesión MoTE-2. ¿Deseas continuar?',
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Sí, finalizar',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text',
      accept: () => this.executeEndSession(),
    });
  }

  executeEndSession(): void {
    const p = this.plan();
    if (!p) {
      return;
    }
    this.errorNotice.set('');
    this.isEndingSession.set(true);
    this.ensureAdminSocketJoined();
    this.socketService.endSession({
      roomId: p.roomId,
      roomCode: this.roomCode || undefined,
      token: this.tokenService.getToken(),
    });
  }

  private ensureAdminSocketJoined(): void {
    if (this.roomCode) {
      this.roomService.joinRoom(this.roomCode);
    }
  }
}
