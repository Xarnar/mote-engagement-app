import { Component, OnInit, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { StudentDropdownOptionsComponent } from '../student-dropdown-options/student-dropdown-options.component';
import { NgIf } from '@angular/common';
import { HeaderComponent } from '../header/header.component';
import { RoomService } from 'src/app/services/room.service';
import { FlashquestionsService } from 'src/app/services/flashquestions.service';
import { NotificationsService } from 'src/app/services/notifications.service';

@Component({
  selector: 'student-layout',
  templateUrl: './layout.component.html',
  styleUrls: ['./layout.component.scss'],
  standalone: true,
  imports: [
    HeaderComponent,
    NgIf,
    StudentDropdownOptionsComponent,
    RouterOutlet,
  ],
})
export class LayoutComponent implements OnInit {
  private readonly roomService = inject(RoomService);
  private readonly flashquestionsService = inject(FlashquestionsService);
  private readonly notificationsService = inject(NotificationsService);
  private readonly router = inject(Router);

  displayModal: boolean = false;
  flashQuestion = this.flashquestionsService.getQuestionAdmin();
  isFlashBannerVisible = this.flashquestionsService.getBannerVisible();

  ngOnInit(): void {
    const roomCode = this.roomService.getRoomCode();
    if (roomCode) {
      this.roomService.joinRoom(roomCode);
    }
    this.notificationsService.reqNotificationPermission();
  }

  get shouldShowFlashBanner(): boolean {
    return (
      this.isFlashBannerVisible() &&
      Boolean(this.flashQuestion()) &&
      !this.router.url.includes('/student/my-doubt')
    );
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
