import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SocketService } from './socket.service';
import { BehaviorSubject, Observable, of, tap } from 'rxjs';
import {
  DashboardActivity,
  RecordActivity,
} from '../interfaces/activity.interface';
import { Emotion } from '../interfaces/emotion.interface';
import { environment } from 'src/environments/environment';
import { HttpClient } from '@angular/common/http';
import { RoomService } from './room.service';
import { PollEngagementResponse } from '../interfaces/pollResponses.interface';

@Injectable({
  providedIn: 'root',
})
export class DataRealTimeService {
  private readonly destroyRef = inject(DestroyRef);

  private Dashboardactivity: DashboardActivity = {
    activityType: '',
    count: 0,
    roomId: '',
    createAt: new Date(),
    updatedAt: new Date(),
    historial: [],
  };
  private Recordactivity: RecordActivity = {
    _id: '',
    activityType: '',
    userId: '',
    roomId: '',
    text: '',
    date: new Date(),
    done: false,
  };
  private emotion: Emotion = {
    _id: '',
    surprised: 0,
    afraid: 0,
    angry: 0,
    sad: 0,
    happy: 0,
  };

  private pollResponseEngagement: PollEngagementResponse = {
    cognitive: 0,
    emotional: 0,
    behavioral: 0,
  };
  private PollEngagementResponseDataSubject =
    new BehaviorSubject<PollEngagementResponse>(this.pollResponseEngagement);
  private emotionsDataSubject = new BehaviorSubject<Emotion>(this.emotion);
  private activitySubject = new BehaviorSubject<DashboardActivity>(
    this.Dashboardactivity
  );
  private activityCommentSubject = new BehaviorSubject<RecordActivity>(
    this.Recordactivity
  );
  public activity$ = this.activitySubject.asObservable();
  public activityComment$ = this.activityCommentSubject.asObservable();
  public emotionsData$ = this.emotionsDataSubject.asObservable();
  public PollEngagementResponseData$ =
    this.PollEngagementResponseDataSubject.asObservable();
  private apiUrl = environment.baseUrl;

  constructor(
    private socketService: SocketService,
    private http: HttpClient,
    private roomService: RoomService
  ) {
    this.socketService
      .on<DashboardActivity>('dashboardActivity')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((activity: DashboardActivity) => {
        this.activitySubject.next(activity);
      });

    this.socketService
      .on<RecordActivity>('activityCommentRealTime')
      .pipe(
        tap((value) =>
          console.log(
            '(tap en data-real-time-service) Escuchando el evento activityCommentRealTime',
            value
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((activity: RecordActivity) => {
        this.activityCommentSubject.next(activity);
      });

    this.socketService
      .on<Emotion>('dashboardEmotions')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((activity: Emotion) => {
        this.emotionsDataSubject.next(activity);
      });

    this.socketService
      .on<PollEngagementResponse>('dashboardPollsEngagement')
      .pipe(
        tap((value) =>
          console.log(
            '(tap en data-real-time-service) Escuchando el evento dashboardPollsEngagement',
            value
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((activity: PollEngagementResponse) => {
        this.PollEngagementResponseDataSubject.next(activity);
      });
  }

  getActivity$(): Observable<DashboardActivity> {
    return this.activity$;
  }

  getActivityComment$(): Observable<RecordActivity> {
    return this.activityComment$;
  }

  getEmotionsDataObservable$(): Observable<Emotion> {
    return this.emotionsData$;
  }

  getPollEngagementResponseObservable$(): Observable<PollEngagementResponse> {
    return this.PollEngagementResponseData$;
  }

  getDashboardActivities(): Observable<DashboardActivity[]> {
    if (this.roomService.getRoomId().length > 0) {
      return this.http.get<DashboardActivity[]>(
        `${this.apiUrl}/dashboard-activities/${this.roomService.getRoomId()}`
      );
    } else {
      return of([]);
    }
  }

  getDashboardEmotions(): Observable<Emotion> {
    if (this.roomService.getRoomId().length > 0) {
      return this.http.get<Emotion>(
        `${this.apiUrl}/dashboard-emotions/${this.roomService.getRoomId()}`
      );
    } else {
      return of(this.emotion);
    }
  }

  getDashboardPollEngagementResponse(): Observable<PollEngagementResponse> {
    if (this.roomService.getRoomId().length > 0) {
      return this.http.get<PollEngagementResponse>(
        `${
          this.apiUrl
        }/dashboard-poll-responses/${this.roomService.getRoomId()}`
      );
    } else {
      return of(this.pollResponseEngagement);
    }
  }

  getCommentsAndDoubts(): Observable<RecordActivity[]> {
    if (this.roomService.getRoomId().length > 0) {
      return this.http.get<RecordActivity[]>(
        `${
          this.apiUrl
        }/recordActivities/${this.roomService.getRoomId()}/comment`
      );
    } else {
      return of([]);
    }
  }

  // get to dashboard-activities/clearIntervals
  clearIntervals(): Observable<{ message: string }> {
    const roomId = this.roomService.getRoomId();
    const query = roomId ? `?roomId=${encodeURIComponent(roomId)}` : '';
    return this.http.get<any>(
      `${this.apiUrl}/dashboard-activities/clearIntervals${query}`
    );
  }
}
