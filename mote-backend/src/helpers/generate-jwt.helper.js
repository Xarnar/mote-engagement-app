const jwt = require('jsonwebtoken');
const config = require('../config/config');
const UserService = require('../services/user.service');

const userService = new UserService();

const generateJWT = (uuid = '', rol = undefined, extraClaims = {}) => {
  return new Promise((resolve, reject) => {
    const payload = {
      uuid: String(uuid),
      ...(rol ? { rol } : {}),
      ...(extraClaims && typeof extraClaims === 'object' ? extraClaims : {}),
    };

    jwt.sign(
      payload,
      config.secretPrivateKey,
      {
        expiresIn: '2h',
      },
      (err, token) => {
        if (err) {
          console.log(err);
          reject('Could not generate token.');
        } else {
          resolve(token);
        }
      }
    );
  });
};

const verifyRawJWT = (token = '') => {
  try {
    if (!token || typeof token !== 'string' || token.length < 10) {
      return null;
    }
    return jwt.verify(token, config.secretPrivateKey);
  } catch (error) {
    return null;
  }
};

const checkJWT = async (token = '') => {
  try {
    const payload = verifyRawJWT(token);
    if (!payload || !payload.uuid) {
      return null;
    }

    if (payload.guest === true && payload.rol === 'USER_ROLE') {
      return {
        _id: payload.uuid,
        rol: 'USER_ROLE',
        status: true,
        guest: true,
        roomId: payload.roomId || null,
      };
    }

    const user = await userService.getById(payload.uuid);
    if (user && user.status !== false) {
      return user;
    }
    return null;
  } catch (error) {
    return null;
  }
};

module.exports = {
  generateJWT,
  verifyRawJWT,
  checkJWT,
};
