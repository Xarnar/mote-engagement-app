import { StudentModality } from './mote2.interface';

export interface Room {
  _id:       string;
  name:      string;
  users:     any[];
  code:      string;
  status:    boolean;
  courseId?: string | null;
  endedAt?:  string | Date | null;
  createdAt: Date;
  __v:       number;
}
export interface JoinRoom{
  roomCode: string | undefined;
  token: string | undefined;
  userId: string | null;  //for save the userId into room table
  modality?: StudentModality;
}
//interface for exists room
export interface RoomExists {
  ok:     boolean;
  token: string;
  error?: string;
  roomId:  string;
  userId:  string;

}

