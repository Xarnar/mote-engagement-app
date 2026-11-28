// import { Component, OnInit, Input, ViewChild, ChangeDetectionStrategy } from '@angular/core';
// import { MenuItem } from 'primeng/api';
// import { Menu, MenuModule } from 'primeng/menu';
// import { Task } from 'src/app/demo/api/comment';
// import { CommentsService } from '../service/comments.service';
// import { RippleModule } from 'primeng/ripple';
// import { ButtonModule } from 'primeng/button';
// import { AvatarModule } from 'primeng/avatar';
// import { AvatarGroupModule } from 'primeng/avatargroup';
// import { FormsModule } from '@angular/forms';
// import { CheckboxModule } from 'primeng/checkbox';
// import { NgFor, NgClass, NgIf, SlicePipe } from '@angular/common';

// @Component({
//     selector: 'app-task-list',
//     templateUrl: './comments-list.component.html',
//     changeDetection: ChangeDetectionStrategy.OnPush,
//     standalone: true,
//     imports: [NgFor, CheckboxModule, FormsModule, NgClass, NgIf, AvatarGroupModule, AvatarModule, ButtonModule, RippleModule, MenuModule, SlicePipe]
// })
// export class CommentsComponent implements OnInit {

//     @Input() comments!: Task[];

//     @Input() title!: string;

//     @ViewChild('menu') menu!: Menu;

//     menuItems: MenuItem[] = [];

//     clickedTask!: Task;

//     constructor(private taskService: CommentsService) { }

//     ngOnInit(): void {
//         this.menuItems = [
//             { label: 'Edit', icon: 'pi pi-pencil', command: () => this.onEdit() },
//             { label: 'Delete', icon: 'pi pi-trash', command: () => this.handleDelete() }
//         ];
//     }

// parseDate(date: Date) {
//     let d = new Date(date);
//     return d.toUTCString().split(' ').slice(1, 3).join(' ');
// }

//     handleDelete() {
//         this.taskService.removeTask(this.clickedTask.id);
//     }

//     toggleMenu(event: Event, task: Task) {
//         this.clickedTask = task;
//         this.menu.toggle(event);
//     }

//     onEdit() {
//         this.taskService.onTaskSelect(this.clickedTask);
//         this.taskService.showDialog('Edit Task', false);
//     }

// onCheckboxChange(event: any, task: Task) {
//     event.originalEvent.stopPropagation();
//     task.completed = event.checked;
//     this.taskService.markAsCompleted(task);
// }
// }
import {
  Component,
  OnInit,
  Input,
  ChangeDetectorRef,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MenuModule } from 'primeng/menu';
import { CommentsService } from '../service/comments.service';
import { RippleModule } from 'primeng/ripple';
import { ButtonModule } from 'primeng/button';
import { AvatarModule } from 'primeng/avatar';
import { AvatarGroupModule } from 'primeng/avatargroup';
import { FormsModule } from '@angular/forms';
import { CheckboxModule } from 'primeng/checkbox';
import { NgFor, NgClass, NgIf, SlicePipe } from '@angular/common';
import { filter } from 'rxjs';
import { RecordActivity } from 'src/app/interfaces/activity.interface';
import { DataRealTimeService } from 'src/app/services/data-real-time.service';
import { SocketService } from 'src/app/services/socket.service';

@Component({
  selector: 'app-task-list',
  templateUrl: './comments-list.component.html',
  standalone: true,
  imports: [
    NgFor,
    CheckboxModule,
    FormsModule,
    NgClass,
    NgIf,
    AvatarGroupModule,
    AvatarModule,
    ButtonModule,
    RippleModule,
    MenuModule,
    SlicePipe,
  ],
})
export class CommentsComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  @Input() comments!: RecordActivity[];
  allComments: RecordActivity[] = [];

  constructor(
    private dataRealTimeService: DataRealTimeService,
    private taskService: CommentsService,
    private socketService: SocketService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit() {
    this.loadPreviousValues();

    this.dataRealTimeService
      .getActivityComment$()
      .pipe(
        filter((activity: RecordActivity) => activity.activityType === 'comment'),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((activity) => {
        this.fetchRealTimeData(activity);
      });
  }

  fetchRealTimeData(activity: RecordActivity) {
    const normalizedActivity: RecordActivity = {
      ...activity,
      date: activity.date ? new Date(activity.date) : new Date(),
    };

    if (normalizedActivity._id) {
      const existingIndex = this.allComments.findIndex(
        (item) => item._id === normalizedActivity._id
      );
      if (existingIndex >= 0) {
        this.allComments[existingIndex] = normalizedActivity;
        this.cdr.detectChanges();
        return;
      }
    }

    this.allComments.push(normalizedActivity);
    this.cdr.detectChanges();
  }

  loadPreviousValues() {
    this.dataRealTimeService
      .getCommentsAndDoubts()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((data: RecordActivity[]) => {
        if (data != null) {
          this.loadCcomments(data);
        }
      });
  }

  loadCcomments(previousData: RecordActivity[]) {
    const mapped = previousData.map((comment) => ({
      ...comment,
      date: comment.date ? new Date(comment.date) : new Date(),
    }));

    const existingIds = new Set(mapped.map((item) => item._id).filter(Boolean));
    const liveOnly = this.allComments.filter(
      (item) => item._id && !existingIds.has(item._id)
    );

    this.allComments = [...mapped, ...liveOnly];
    this.cdr.detectChanges();
  }

  onCheckboxChange(event: any, task: RecordActivity) {
    event.originalEvent?.stopPropagation();
    task.done = Boolean(event.checked);
    if (task._id) {
      this.socketService.emit('markAsDone', { id: task._id, done: task.done });
    }
    this.taskService.markAsCompleted(task);
  }

  parseDate(date: Date | string) {
    const d = new Date(date);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
}
