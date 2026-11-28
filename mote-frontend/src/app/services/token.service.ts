import { Injectable } from '@angular/core';
import { getCookie, setCookie, removeCookie } from 'typescript-cookie';
import jwt_decode from 'jwt-decode';
import { JwtPayload } from '../interfaces/jwtPayLoad.interface';

/**
 * Service for managing tokens.
 * @class
 */
@Injectable({
  providedIn: 'root'
})
export class TokenService {

  constructor() { }

  /**
   * Saves the token to a cookie.
   * @param {string} token - The token to be saved.
   */
  saveToken(token: string) {
    setCookie('token-mote', token, { expires: 1, path: '/' }); // 1 day
  }

  /**
   * Retrieves the token from the cookie.
   * @returns {string | undefined} The token.
   */
  getToken() {
    const token = getCookie('token-mote');
    return token;
  }

  /**
   * Removes the token from the cookie.
   */
  removeToken() {
    removeCookie('token-mote');
  }

  /**
   * Removes the refresh token from the cookie.
   */
  removeRefreshToken() {
    if (this.getRefreshToken()) {
      removeCookie('refresh-token-mote');
    }
  }

  /**
   * Saves the refresh token to a cookie.
   * @param {string} token - The refresh token to be saved.
   */
  saveRefreshToken(token: string) {
    setCookie('refresh-token-mote', token, { expires: 1, path: '/' });
  }

  /**
   * Retrieves the refresh token from the cookie.
   * @returns {string | undefined} The refresh token.
   */
  getRefreshToken() {
    const token = getCookie('refresh-token-mote');
    return token;
  }

  /**
   * Checks if the token is valid.
   * @returns {boolean} True if the token is valid, false otherwise.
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
   * Checks if the refresh token is valid.
   * @returns {boolean} True if the refresh token is valid, false otherwise.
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
