import { CommonModule } from '@angular/common';
import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TagModule } from 'primeng/tag';
import { StudentModality } from 'src/app/interfaces/mote2.interface';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';
import { RoomService } from 'src/app/services/room.service';
import { SocketService } from 'src/app/services/socket.service';
import { TokenService } from 'src/app/services/token.service';

@Component({
  selector: 'student-quick-poll-modal',
  standalone: true,
  imports: [CommonModule, ButtonModule, DialogModule, TagModule],
  templateUrl: './quick-poll-modal.component.html',
  styleUrl: './quick-poll-modal.component.scss',
})
export class QuickPollModalComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly mote2Service = inject(Mote2SessionService);
  private readonly roomService = inject(RoomService);
  private readonly socketService = inject(SocketService);
  private readonly tokenService = inject(TokenService);

  readonly poll = this.mote2Service.pendingQuickPoll;
  readonly selectedModality = this.mote2Service.studentModality;

  readonly comprehension = signal<0 | 1 | null>(null);
  readonly affective = signal<0 | 1 | null>(null);
  readonly submitted = signal<boolean>(false);
  readonly serverConfirmed = signal<boolean>(false);
  readonly errorMessage = signal<string>('');

  readonly isVisible = computed(() => this.poll() !== null);
  readonly canSubmit = computed(
    () =>
      this.comprehension() !== null &&
      this.affective() !== null &&
      !this.submitted()
  );

  private autoCloseTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(
      () => {
        const currentPoll = this.poll();
        if (currentPoll) {
          this.clearAutoCloseTimer();
          this.comprehension.set(null);
          this.affective.set(null);
          this.submitted.set(false);
          this.serverConfirmed.set(false);
          this.errorMessage.set('');
        }
      },
      { allowSignalWrites: true }
    );
  }

  ngOnInit(): void {
    this.socketService
      .onSuccess()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((msg) => {
        if (
          this.submitted() &&
          typeof msg === 'string' &&
          msg.toLowerCase().includes('quick poll')
        ) {
          this.serverConfirmed.set(true);
        }
      });

    this.socketService
      .onError()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((msg) => {
        if (
          this.isVisible() &&
          typeof msg === 'string' &&
          msg.toLowerCase().includes('quick poll')
        ) {
          this.clearAutoCloseTimer();
          this.submitted.set(false);
          this.serverConfirmed.set(false);
          this.errorMessage.set(
            'No se pudo guardar tu respuesta. Intenta enviarla nuevamente.'
          );
        }
      });

    this.destroyRef.onDestroy(() => {
      this.clearAutoCloseTimer();
    });
  }

  selectComprehension(value: 0 | 1): void {
    if (this.submitted()) {
      return;
    }
    this.comprehension.set(value);
    this.errorMessage.set('');
  }

  selectAffective(value: 0 | 1): void {
    if (this.submitted()) {
      return;
    }
    this.affective.set(value);
    this.errorMessage.set('');
  }

  selectModality(modality: Extract<StudentModality, 'aula' | 'distancia'>): void {
    this.mote2Service.setStudentModality(modality);
    const roomCode = this.roomService.getRoomCode();
    if (roomCode) {
      this.roomService.joinRoom(roomCode, undefined, modality);
    }
  }

  submit(): void {
    const activePoll = this.poll();
    const comp = this.comprehension();
    const aff = this.affective();
    if (!activePoll || comp === null || aff === null || this.submitted()) {
      return;
    }

    const modality = this.mote2Service.getEffectiveStudentModality();
    const roomId = activePoll.roomId || this.roomService.getRoomId();
    const roomCode = this.roomService.getRoomCode() || undefined;

    this.errorMessage.set('');
    this.socketService.submitQuickPoll({
      roomId,
      roomCode,
      segmentIndex: activePoll.segmentIndex,
      comprehension: comp,
      affective: aff,
      modality,
      token: this.tokenService.getToken(),
    });

    this.submitted.set(true);
    this.clearAutoCloseTimer();
    this.autoCloseTimer = setTimeout(() => {
      this.closeModal();
    }, 3500);
  }

  handleVisibleChange(visible: boolean): void {
    if (!visible && this.submitted()) {
      this.closeModal();
    }
  }

  closeModal(): void {
    if (!this.submitted()) {
      return;
    }
    this.clearAutoCloseTimer();
    this.mote2Service.dismissQuickPoll();
  }

  private clearAutoCloseTimer(): void {
    if (this.autoCloseTimer) {
      clearTimeout(this.autoCloseTimer);
      this.autoCloseTimer = undefined;
    }
  }
}
