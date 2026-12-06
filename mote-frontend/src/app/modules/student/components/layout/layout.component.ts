import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterOutlet } from '@angular/router';
import { StudentDropdownOptionsComponent } from '../student-dropdown-options/student-dropdown-options.component';
import { NgIf } from '@angular/common';
import { HeaderComponent } from '../header/header.component';
import { QuickPollModalComponent } from '../quick-poll-modal/quick-poll-modal.component';
import { RoomService } from 'src/app/services/room.service';
import { FlashquestionsService } from 'src/app/services/flashquestions.service';
import { NotificationsService } from 'src/app/services/notifications.service';
import { Mote2SessionService } from 'src/app/services/mote2-session.service';
import { SocketService } from 'src/app/services/socket.service';
import {
  StudentModality,
  formatSegmentTypeLabel,
} from 'src/app/interfaces/mote2.interface';

@Component({
  selector: 'student-layout',
  templateUrl: './layout.component.html',
  styleUrls: ['./layout.component.scss'],
  standalone: true,
  imports: [
    HeaderComponent,
    NgIf,
    StudentDropdownOptionsComponent,
    QuickPollModalComponent,
    RouterOutlet,
  ],
})
export class LayoutComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly roomService = inject(RoomService);
  private readonly flashquestionsService = inject(FlashquestionsService);
  private readonly notificationsService = inject(NotificationsService);
  private readonly mote2Service = inject(Mote2SessionService);
  private readonly socketService = inject(SocketService);
  private readonly router = inject(Router);

  displayModal: boolean = false;
  flashQuestion = this.flashquestionsService.getQuestionAdmin();
  isFlashBannerVisible = this.flashquestionsService.getBannerVisible();

  readonly activePlan = this.mote2Service.activePlan;
  readonly currentSegment = this.mote2Service.currentSegment;
  readonly studentModality = this.mote2Service.studentModality;
  readonly editingModality = signal<boolean>(false);
  readonly sessionEndedVisible = signal<boolean>(false);

  private redirectTimer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.mote2Service.syncStudentModalityFromSession();
    const roomCode = this.roomService.getRoomCode();
    const roomId = this.roomService.getRoomId();
    const storedModality = this.studentModality() ?? undefined;

    if (roomCode) {
      this.roomService.joinRoom(roomCode, undefined, storedModality);
    }
    if (roomId) {
      this.mote2Service
        .ensureSessionPlanLoaded(roomId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe();
    }

    this.socketService
      .onSessionEnded()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => {
        const currentRoomId = this.roomService.getRoomId();
        if (currentRoomId && event?.roomId && String(event.roomId) !== String(currentRoomId)) {
          return;
        }
        this.handleSessionEnded();
      });

    this.destroyRef.onDestroy(() => {
      if (this.redirectTimer) {
        clearTimeout(this.redirectTimer);
      }
    });

    this.notificationsService.reqNotificationPermission();
  }

  get shouldShowFlashBanner(): boolean {
    return (
      this.isFlashBannerVisible() &&
      Boolean(this.flashQuestion()) &&
      !this.router.url.includes('/student/my-doubt')
    );
  }

  get showModalitySelector(): boolean {
    return this.studentModality() === null || this.editingModality();
  }

  formatType(type: string | undefined | null): string {
    return formatSegmentTypeLabel(type);
  }

  formatModalityLabel(modality: StudentModality | null): string {
    if (modality === 'aula') {
      return 'En aula';
    }
    if (modality === 'distancia') {
      return 'A distancia';
    }
    return 'Sin definir';
  }

  chooseModality(modality: Extract<StudentModality, 'aula' | 'distancia'>): void {
    this.mote2Service.setStudentModality(modality);
    this.editingModality.set(false);
    const roomCode = this.roomService.getRoomCode();
    if (roomCode) {
      this.roomService.joinRoom(roomCode, undefined, modality);
    }
  }

  toggleModalityEditor(): void {
    this.editingModality.update((current) => !current);
  }

  redirectAfterSessionEnd(): void {
    if (this.redirectTimer) {
      clearTimeout(this.redirectTimer);
      this.redirectTimer = undefined;
    }
    this.sessionEndedVisible.set(false);
    this.router.navigate(['/auth']);
  }

  private handleSessionEnded(): void {
    if (this.sessionEndedVisible()) {
      return;
    }
    this.sessionEndedVisible.set(true);
    this.mote2Service.clearStudentState();
    this.roomService.clearStudentSession();
    this.socketService.disconnect();
    this.notificationsService.launchNotification(
      'Clase finalizada',
      'El docente cerró la sesión. Gracias por participar.'
    );
    this.redirectTimer = setTimeout(() => {
      this.redirectAfterSessionEnd();
    }, 2800);
  }

  goToFlashQuestion(): void {
    this.flashquestionsService.dismissBanner();
    this.router.navigate(['/student/my-doubt']);
  }

  dismissFlashBanner(event: Event): void {
    event.stopPropagation();
    this.flashquestionsService.dismissBanner();
  }

  openModal() {
    this.displayModal = true;
  }

  onOptionSelected(option: string) {
    this.navigateToHomePage();
    this.displayModal = false;
  }

  navigateToHomePage() {
    this.router.navigate(['/student/home']);
  }
}
