import { Injectable } from '@angular/core';
import jwt_decode from 'jwt-decode';
import { JwtPayload } from '../interfaces/jwtPayLoad.interface';

const ACCESS_TOKEN_KEY = 'token-mote';
const REFRESH_TOKEN_KEY = 'refresh-token-mote';

/**
 * Service for managing JWT tokens isolated per browser tab via sessionStorage.
 * Allows simultaneous teacher and student sessions in separate normal tabs.
 */
@Injectable({
  providedIn: 'root',
})
export class TokenService {
  private readonly memoryStore = new Map<string, string>();

  private setItem(key: string, value: string): void {
    this.memoryStore.set(key, value);
    try {
      sessionStorage.setItem(key, value);
    } catch {
      // sessionStorage may be unavailable in restricted contexts; keep in-memory copy
    }
  }

  private getItem(key: string): string | undefined {
    try {
      const stored = sessionStorage.getItem(key);
      if (stored !== null) {
        this.memoryStore.set(key, stored);
        return stored;
      }
      this.memoryStore.delete(key);
      return undefined;
    } catch {
      return this.memoryStore.get(key);
    }
  }

  private removeItem(key: string): void {
    this.memoryStore.delete(key);
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }

  /**
   * Saves the access JWT token in sessionStorage (scoped to the current tab).
   */
  saveToken(token: string): void {
    this.setItem(ACCESS_TOKEN_KEY, token);
  }

  /**
   * Retrieves the access JWT token from sessionStorage.
   */
  getToken(): string | undefined {
    return this.getItem(ACCESS_TOKEN_KEY);
  }

  /**
   * Removes the access JWT token from sessionStorage.
   */
  removeToken(): void {
    this.removeItem(ACCESS_TOKEN_KEY);
  }

  /**
   * Saves the refresh JWT token in sessionStorage (scoped to the current tab).
   */
  saveRefreshToken(token: string): void {
    this.setItem(REFRESH_TOKEN_KEY, token);
  }

  /**
   * Retrieves the refresh JWT token from sessionStorage.
   */
  getRefreshToken(): string | undefined {
    return this.getItem(REFRESH_TOKEN_KEY);
  }

  /**
   * Removes the refresh JWT token from sessionStorage.
   */
  removeRefreshToken(): void {
    this.removeItem(REFRESH_TOKEN_KEY);
  }

  /**
   * Checks if the access token is valid and not expired.
   */
  isValidToken(): boolean {
    const decodeToken = this.decodeToken();
    if (decodeToken && decodeToken.exp) {
      const tokenDate = new Date(0);
      tokenDate.setUTCSeconds(decodeToken.exp);
      const today = new Date();
      return tokenDate.getTime() > today.getTime();
    }
    return false;
  }

  /**
   * Checks if the refresh token is valid and not expired.
   */
  isValidRefreshToken(): boolean {
    const token = this.getRefreshToken();
    if (!token) {
      return false;
    }
    try {
      const decodeToken = jwt_decode<JwtPayload>(token);
      if (decodeToken && decodeToken.exp) {
        const tokenDate = new Date(0);
        tokenDate.setUTCSeconds(decodeToken.exp);
        const today = new Date();
        return tokenDate.getTime() > today.getTime();
      }
    } catch {
      return false;
    }
    return false;
  }

  decodeToken(): JwtPayload | null {
    const token = this.getToken();
    if (!token) {
      return null;
    }
    try {
      return jwt_decode<JwtPayload>(token);
    } catch {
      return null;
    }
  }
}
