import {
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { FormBuilder, FormGroup } from '@angular/forms';
import { Router } from '@angular/router';
import { Question } from 'src/app/interfaces/poll.interface';
import { PollService } from '../../../../services/poll.service';
import { PollResponse } from 'src/app/interfaces/models/pollResponse.interface';
import { Subscription } from 'rxjs';
import { RoomService } from 'src/app/services/room.service';
import { ButtonTextComponent } from '../../components/button-text/button-text.component';
import { LikertQuestionComponent } from '../../components/likert-question/likert-question.component';
import { NgIf } from '@angular/common';
import { TitlePageComponent } from '../../components/title-page/title-page.component';

@Component({
  selector: 'app-my-poll',
  templateUrl: './my-poll.component.html',
  styleUrls: ['./my-poll.component.scss'],
  standalone: true,
  imports: [
    TitlePageComponent,
    NgIf,
    LikertQuestionComponent,
    ButtonTextComponent,
  ],
})
export class MyPollComponent implements OnInit, OnDestroy {
  questionIndex = 0;
  pollTitle: string = '';
  questions: Question[] = [];
  surveyForm: FormGroup = this.formBuilder.group({});
  buttonNext = 'Siguiente';
  buttonPrevious = 'Anterior';
  isPreviousButtonEnabled = false;
  pollID: string = '';
  surveyStatus: boolean = false;
  isAnswered: boolean = true;
  private pollSubscription: Subscription = new Subscription();
  numero: number = 0;

  constructor(
    private router: Router,
    private pollService: PollService,
    private roomService: RoomService,
    private formBuilder: FormBuilder
  ) {}

  ngOnDestroy(): void {
    this.pollSubscription.unsubscribe();
  }

  ngOnInit(): void {
    this.pollSubscription = this.pollService
      .getPoll$()
      .subscribe((poll) => {
        if (poll) {
          this.pollTitle = poll.pollTitle;
          this.questions = poll.questions || [];
          this.pollID = poll._id;
          this.loadQuestion();
        } else {
          this.router.navigate(['/student/home']);
        }
      });
  }

  get currentPollQuestion() {
    return this.questions[this.questionIndex];
  }

  isQuestionAnswered() {
    return this.surveyForm.invalid;
  }

  loadQuestion() {
    this.questionIndex = 0;
    this.isAnswered = true;
    this.buttonNext = this.questions.length <= 1 ? 'Enviar' : 'Siguiente';
    this.surveyForm = this.formBuilder.group({
      PollId: this.formBuilder.control(this.pollID),
    });
  }

  navigateToNext() {
    if (this.surveyForm.valid) {
      this.questionIndex++;
      this.isAnswered = true;
    } else {
      this.isAnswered = false;
    }

    if (this.questionIndex + 1 === this.questions.length) {
      this.buttonNext = 'Enviar';
    }

    if (this.questionIndex >= this.questions.length && this.questions.length > 0) {
      this.submitSurvey();
      this.router.navigate(['/student/my-success']);
      this.questionIndex = this.questions.length - 1;
    }
  }

  previousQuestion() {
    if (this.questionIndex > 0 && this.surveyForm.valid) {
      this.questionIndex--;
      this.buttonNext = 'Siguiente';
      this.isAnswered = true;
    } else {
      this.isAnswered = false;
    }
  }

  submitSurvey() {
    if (this.surveyForm.valid) {
      const data = this.surveyForm.value;
      const pollId = data.PollId || this.pollID;

      const responses = Object.keys(data)
        .filter((key) => key !== 'PollId')
        .map((key) => {
          let option: number[];
          if (typeof data[key] === 'number') {
            option = [data[key]];
          } else if (typeof data[key] === 'object' && data[key] !== null) {
            option = Object.keys(data[key])
              .filter((subKey) => data[key][subKey])
              .map((subKey) => Number(subKey));
          } else {
            option = [];
          }
          return {
            questionId: key,
            option,
          };
        });

      const roomId = this.roomService.getRoomId();
      const pollResponse: PollResponse = {
        roomId,
        pollId,
        responses,
      };
      this.pollService.savePollResponses(pollResponse);
      this.pollService.setPollSavedLocalStorage(pollId || 'true');
      this.pollService.setPollActive$(false);
    }
  }
}
