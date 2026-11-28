export interface JwtPayload {
  uuid?: string;
  uid?: string;
  rol?: string;
  guest?: boolean;
  roomId?: string;
  roomCode?: string;
  iat: number;
  exp: number;
}
