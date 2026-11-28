import {
  Component,
  Input,
  OnChanges,
  OnInit,
  SimpleChanges,
} from '@angular/core';
import { FormGroup, FormBuilder, Validators, ReactiveFormsModule } from '@angular/forms';
import { Question } from 'src/app/interfaces/poll.interface';
import { NgClass, NgFor } from '@angular/common';

@Component({
  selector: 'app-likert-question',
  templateUrl: './likert-question.component.html',
  styleUrls: ['./likert-question.component.scss'],
  standalone: true,
  imports: [ReactiveFormsModule, NgClass, NgFor],
})
export class LikertQuestionComponent implements OnInit, OnChanges {
  @Input() question!: Question;
  @Input() form!: FormGroup;
  myOption = this.formBuilder.group({});
  formInvalid: boolean = true;

  constructor(private formBuilder: FormBuilder) {}

  ngOnInit() {
    this.buildForm();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['question'] || changes['form']) {
      this.buildForm();
    }
  }

  buildForm() {
    if (!this.question?._id || !this.form) {
      return;
    }
    if (!this.form.contains(this.question._id)) {
      this.form.addControl(
        this.question._id,
        this.formBuilder.control(null, [Validators.required])
      );
    }
  }

  get answers() {
    return this.question.answers;
  }

  get isAnswered() {
    return (
      this.form.dirty === true && !this.form.get(this.question._id)?.errors
    );
  }
}
