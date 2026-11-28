import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, Observable } from 'rxjs';
import { Poll } from '../interfaces/poll.interface';
import { SocketService } from './socket.service';
import { HttpClient } from '@angular/common/http';
import { environment } from 'src/environments/environment';
import PollResponse from '../interfaces/models/pollResponse.interface';
import { RoomService } from './room.service';

const baseUrl = environment.baseUrl;

@Injectable({
  providedIn: 'root',
})
export class PollService {
  private readonly destroyRef = inject(DestroyRef);

  private pollSubject = new BehaviorSubject<Poll | null>(null);
  public poll$ = this.pollSubject.asObservable();

  private isPollActivedSubject = new BehaviorSubject<boolean>(false);
  public isPollActived$ = this.isPollActivedSubject.asObservable();

  constructor(
    private socketService: SocketService,
    private http: HttpClient,
    private roomService: RoomService
  ) {
    this.socketService
      .on<Poll>('putPolls')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((poll: Poll) => {
        const savedPollId = this.getPollSavedLocalStorage();
        if (savedPollId && poll?._id && savedPollId !== poll._id) {
          this.deletePollSavedLocalStorage();
        }
        this.pollSubject.next(poll);
        this.isPollActivedSubject.next(!this.isPollAnswered(poll?._id));
      });

    this.socketService
      .on<string>('closePoll')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.pollSubject.next(null);
        this.isPollActivedSubject.next(false);
        this.deletePollSavedLocalStorage();
      });
  }

  getPoll$(): Observable<Poll | null> {
    return this.poll$;
  }

  isPollActive$(): Observable<boolean> {
    return this.isPollActived$;
  }

  setPollActive$(isPollActive: boolean) {
    this.isPollActivedSubject.next(isPollActive);
  }

  getAllPolls(): Observable<Poll[]> {
    return this.http.get<Poll[]>(`${baseUrl}/polls`);
  }

  //save poll with socket
  savePollResponses(pollResponse: PollResponse) {
    this.socketService.emit('savePollResponses', pollResponse);
  }

  setPollSavedLocalStorage(pollIdOrStatus: string) {
    localStorage.setItem('pollSaved', pollIdOrStatus);
  }

  getPollSavedLocalStorage() {
    return localStorage.getItem('pollSaved');
  }

  isPollAnswered(pollId?: string): boolean {
    const saved = this.getPollSavedLocalStorage();
    if (!saved) {
      return false;
    }
    const targetPollId = pollId || this.pollSubject.value?._id;
    if (targetPollId) {
      return saved === targetPollId;
    }
    return Boolean(saved);
  }

  deletePollSavedLocalStorage() {
    localStorage.removeItem('pollSaved');
  }

  sendPoll(Poll: string) {
    const roomCode = this.roomService.getRoomCode();
    const idPoll: string = Poll;
    const data = {
      roomCode: roomCode,
      idPoll: idPoll,
    };
    this.socketService.emit('sendPoll', data);
  }

  closePoll(Poll?: string) {
    const roomCode = this.roomService.getRoomCode();
    const idPoll: string = Poll || '';
    const data = {
      roomCode: roomCode,
      idPoll: idPoll,
    };
    this.socketService.emit('closePoll', data);
  }
}
