const { OAuth2Client } = require('google-auth-library');
const boom = require('@hapi/boom');
const config = require('../config/config');
const UserService = require('./user.service');
const { generateJWT } = require('../helpers/generate-jwt.helper');

class AuthService {
  constructor({
    googleClient = null,
    userService = new UserService(),
    googleClientId = config.googleClienteId,
    jwtGenerator = generateJWT,
  } = {}) {
    this.googleClientId = googleClientId;
    this.googleClient = googleClient || new OAuth2Client(this.googleClientId);
    this.userService = userService;
    this.jwtGenerator = jwtGenerator;
  }

  /**
   * Verifies a Google ID token cryptographically and returns its payload.
   * @param {string} idToken
   * @returns {Promise<import('google-auth-library').TokenPayload>}
   */
  async verifyGoogleToken(idToken) {
    if (!this.googleClientId) {
      throw boom.badImplementation('GOOGLE_CLIENT_ID is not configured');
    }

    let ticket;
    try {
      ticket = await this.googleClient.verifyIdToken({
        idToken,
        audience: this.googleClientId,
      });
    } catch (error) {
      throw boom.unauthorized('Invalid or expired Google token');
    }

    const payload = ticket.getPayload();
    if (!payload || !payload.email || payload.email_verified !== true) {
      throw boom.unauthorized('Google account email is not verified');
    }

    return payload;
  }

  /**
   * Authenticates a teacher/admin using a verified Google ID token.
   * Never trusts client-provided roles.
   * @param {string} idToken
   * @returns {Promise<{ ok: boolean, token: string, userId: any, rol: string }>}
   */
  async loginWithGoogle(idToken) {
    const payload = await this.verifyGoogleToken(idToken);
    const email = payload.email.toLowerCase().trim();

    let user = await this.userService.getByEmail(email);

    if (!user) {
      user = await this.userService.createAdmin({
        name: payload.name || email.split('@')[0],
        email,
        avatar: payload.picture || '',
        google: true,
        idGoogle: payload.sub,
        rol: 'ADMIN_ROLE',
      });
    } else {
      if (user.status === false) {
        throw boom.unauthorized('User account is disabled');
      }
      if (user.rol !== 'ADMIN_ROLE') {
        throw boom.forbidden('User does not have administrator permissions');
      }
    }

    const token = await this.jwtGenerator(user._id, user.rol);

    return {
      ok: true,
      token,
      userId: user._id,
      rol: user.rol,
    };
  }
}

module.exports = AuthService;
