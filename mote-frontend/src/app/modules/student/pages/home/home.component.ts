import {
  Component,
  OnInit,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RoomService } from '../../../../services/room.service';
import { ACTIVITY } from '../../enums/activity.enum';
import { PollService } from 'src/app/services/poll.service';
import { ActivityService } from 'src/app/services/activity.service';
import { combineLatest } from 'rxjs';

import { SumService } from 'src/app/services/sum.service';
import { Router, RouterLink } from '@angular/router';
import { FooterComponent } from '../../components/footer/footer.component';
import { ButtonIconTextComponent } from '../../components/button-icon-text/button-icon-text.component';
import { StudentProgressBarComponent } from '../../components/student-progress-bar/student-progress-bar.component';

@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.scss'],
  standalone: true,
  imports: [
    StudentProgressBarComponent,
    ButtonIconTextComponent,
    RouterLink,
    FooterComponent,
  ],
})
export class HomeComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  roomCode = this.roomService.getRoomCode(); //get data from URL
  roomId = this.roomService.getRoomId();
  ACTIVITY = ACTIVITY; //This is for bind enum in html
  buttonColor: string = '';
  isButtonDisabled: boolean = true;

  constructor(
    private roomService: RoomService,
    private pollService: PollService,
    private activityService: ActivityService,
    private sumService: SumService,
    private router: Router
  ) {
    combineLatest([
      this.pollService.isPollActive$(),
      this.pollService.getPoll$(),
    ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([isPollActive, poll]) => {
        const isPollSaved = this.pollService.isPollAnswered(poll?._id);
        if (isPollActive && poll && !isPollSaved) {
          this.buttonColor = '#fffec8';
          this.isButtonDisabled = false;
        } else {
          this.buttonColor = '';
          this.isButtonDisabled = true;
        }
      });
  }

  ngOnInit(): void {
    if (this.roomCode) {
      this.roomService.joinRoom(this.roomCode);
    }

  }


  buttonSaveActivity(activity: ACTIVITY) {
    if (this.roomCode) {
      if (this.roomId) {
        this.activityService.saveActivity(this.roomId, activity);
      }
    }
  }

  handlerButtonLoveClass() {
    this.buttonSaveActivity(ACTIVITY.iloveit);
    this.sumService.addValuePointsLoveClass();
  }
  handlerButtonSleep() {
    this.buttonSaveActivity(ACTIVITY.sleep);
    this.sumService.addValuePointsSleep();
  }

  handlerButtonTakeBreak() {
    this.buttonSaveActivity(ACTIVITY.break);
    this.sumService.addValuePointsTakeBreak();
  }

  handlerButtonDonotGetIt() {
    this.buttonSaveActivity(ACTIVITY.iDontGetIt);
    this.sumService.addValuePointsDoNotGetIt();
  }

  handlerButtonSendComment() {
    this.router.navigateByUrl('/student/my-comment');
  }

  handlerButtonEmotions() {
    this.sumService.addValuePointsEmotions();
    this.router.navigateByUrl('/student/my-emotions');
  }
}
