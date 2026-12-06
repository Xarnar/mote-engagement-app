import { Injectable } from '@angular/core';
import { SocketService } from './socket.service';
import { Activity } from '../interfaces/activity.interface';
import { StudentModality } from '../interfaces/mote2.interface';
import { ACTIVITY } from '../modules/student/enums/activity.enum';
import { RoomService } from './room.service';

@Injectable({
  providedIn: 'root',
})
export class ActivityService {
  constructor(
    private socketService: SocketService,
    private roomService: RoomService
  ) {}

  saveActivity(roomId: string, activity: ACTIVITY, modality?: StudentModality) {
    const resolvedModality =
      modality ?? this.roomService.getStudentModality() ?? 'no_especificado';
    this.socketService.emit<Activity>('saveActivity', {
      roomId,
      activityType: activity,
      userId: this.roomService.getUserId(),
      modality: resolvedModality,
    });
  }

  saveComment(
    roomId: string,
    activityType: ACTIVITY,
    text: string,
    modality?: StudentModality
  ) {
    const resolvedModality =
      modality ?? this.roomService.getStudentModality() ?? 'no_especificado';
    this.socketService.emit('saveActivityComment', {
      roomId,
      activityType,
      text,
      userId: this.roomService.getUserId(),
      done: false,
      modality: resolvedModality,
    });
  }
}
