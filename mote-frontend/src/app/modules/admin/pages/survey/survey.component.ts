import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { Poll } from 'src/app/interfaces/poll.interface';
import { NgFor, NgIf } from '@angular/common';
import { PollService } from 'src/app/services/poll.service';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { Ripple } from 'primeng/ripple';

@Component({
  selector: 'app-survey',
  standalone: true,
  imports: [AvatarModule, ButtonModule, NgFor, NgIf, ReactiveFormsModule, Ripple],
  templateUrl: './survey.component.html',
  styleUrl: './survey.component.scss',
})
export class SurveyComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  pollList: Poll[] = [];
  myPolls: FormGroup = this.formBuilder.group({});
  pollControlName = 'IdControl';
  pollID: string = '';
  activePollId: string = '';
  pollSent: boolean[] = [];
  pollClosed: boolean[] = [];

  constructor(
    private pollService: PollService,
    private formBuilder: FormBuilder
  ) {}

  ngOnInit(): void {
    this.activePollId = localStorage.getItem('PollID') || '';
    this.pollService
      .getAllPolls()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((polls: Poll[]) => {
        if (polls) {
          this.pollList = polls;
          this.pollSent = new Array(this.pollList.length).fill(false);
          this.pollClosed = new Array(this.pollList.length).fill(false);
          this.buildForm();
        }
      });
  }

  buildForm() {
    if (!this.myPolls.contains(this.pollControlName)) {
      this.myPolls.addControl(
        this.pollControlName,
        this.formBuilder.control(null, [Validators.required])
      );
    }
  }

  sendPoll(pollId: string, index: number) {
    this.pollID = pollId;
    this.activePollId = pollId;
    this.pollService.sendPoll(this.pollID);
    localStorage.setItem('PollID', this.pollID);
    this.pollClosed = this.pollClosed.map(() => false);
    this.pollSent[index] = true;
    setTimeout(() => {
      this.pollSent[index] = false;
    }, 3000);
  }

  closePoll(pollId: string, index: number) {
    this.pollService.closePoll(pollId);
    if (this.activePollId === pollId) {
      this.activePollId = '';
      localStorage.removeItem('PollID');
    }
    this.pollSent[index] = false;
    this.pollClosed[index] = true;
    setTimeout(() => {
      this.pollClosed[index] = false;
    }, 3000);
  }
}
