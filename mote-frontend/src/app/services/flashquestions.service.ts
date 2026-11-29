import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SocketService } from './socket.service';
import { RoomService } from './room.service';
import { NotificationsService } from './notifications.service';
import { ACTIVITY } from '../modules/student/enums/activity.enum';
import { Activity } from '../interfaces/activity.interface';

@Injectable({
  providedIn: 'root',
})
export class FlashquestionsService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly socketService = inject(SocketService);
  private readonly roomService = inject(RoomService);
  private readonly notificationsService = inject(NotificationsService);

  private _flashQuestion = signal('');
  private answers = signal<Activity[]>([]);
  private bannerVisible = signal(false);

  private questionAdminNotification = computed(() => !this._flashQuestion());
  private changeColor = computed(() => (this._flashQuestion() ? '#fffec8' : ''));

  constructor() {
    this.socketService
      .on<string>('putFlashQuestionsAdmin')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((question: string) => {
        const normalizedQuestion = (question || '').trim();
        this._flashQuestion.set(normalizedQuestion);
        if (normalizedQuestion) {
          this.bannerVisible.set(true);
          this.notificationsService.launchNotification(
            'Nueva pregunta rápida del docente',
            normalizedQuestion
          );
        } else {
          this.bannerVisible.set(false);
        }
      });

    this.socketService
      .on<string>('closeFlashQuestion')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.clearQuestion();
      });

    this.socketService
      .on<Activity>('activityFlashquestionRealTime')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((flashanswer: Activity) => {
        this.answers.update((currentAnswers) => [...currentAnswers, flashanswer]);
      });
  }

  getNotificationQuestionUser() {
    return this.questionAdminNotification;
  }

  getColor() {
    return this.changeColor;
  }

  getBannerVisible() {
    return this.bannerVisible;
  }

  dismissBanner() {
    this.bannerVisible.set(false);
  }

  clearQuestion() {
    this._flashQuestion.set('');
    this.bannerVisible.set(false);
  }

  sendQuestion(question: string) {
    const trimmed = question.trim();
    if (!trimmed) {
      return;
    }
    localStorage.setItem('ActiveFlashQuestion', trimmed);
    this.socketService.emit('sendFlashQuestion', {
      roomId: this.roomService.getRoomId(),
      roomCode: this.roomService.getRoomCode(),
      question: trimmed,
      userId: this.roomService.getUserId(),
    });
  }

  closeQuestion() {
    this.clearQuestion();
    localStorage.removeItem('ActiveFlashQuestion');
    this.socketService.emit('closeFlashQuestion', {
      roomId: this.roomService.getRoomId(),
      roomCode: this.roomService.getRoomCode(),
    });
  }

  getQuestionAdmin() {
    return this._flashQuestion;
  }

  getAnswers() {
    return this.answers;
  }

  sendFlashAnswertoAdmin(roomId: string, activityType: ACTIVITY, text: string) {
    this.socketService.emit('saveActivityFlashAnswer', {
      roomId,
      activityType,
      text,
      userId: this.roomService.getUserId(),
      done: false,
    });
  }
}
