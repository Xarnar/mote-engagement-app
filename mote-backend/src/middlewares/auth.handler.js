const boom = require('@hapi/boom');
const jwt = require('jsonwebtoken');

const config = require('./../config/config');
const UserService = require('./../services/user.service');

const userService = new UserService();

const ROLES = {
  ADMIN: 'ADMIN_ROLE',
  USER: 'USER_ROLE',
};

function checkApiKey(req, res, next) {
  const apiKey = req.headers['api'];
  if (apiKey === config.apiKey) {
    next();
  } else {
    next(boom.unauthorized());
  }
}

async function verifyJWT(req, res, next) {
  try {
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next(boom.unauthorized('Missing or invalid Authorization header'));
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return next(boom.unauthorized('Missing authentication token'));
    }

    let payload;
    try {
      payload = jwt.verify(token, config.secretPrivateKey);
    } catch (err) {
      return next(boom.unauthorized('Invalid or expired token'));
    }

    if (!payload || !payload.uuid) {
      return next(boom.unauthorized('Invalid token payload'));
    }

    if (payload.guest === true && payload.rol === ROLES.USER) {
      req.user = {
        _id: payload.uuid,
        rol: ROLES.USER,
        status: true,
        guest: true,
        roomId: payload.roomId || null,
      };
      return next();
    }

    const user = await userService.getById(payload.uuid);
    if (!user || user.status === false) {
      return next(boom.unauthorized('User not found or inactive'));
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(boom.unauthorized('Authentication failed'));
  }
}

function checkRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(boom.unauthorized('User not authenticated'));
    }

    if (!allowedRoles.includes(req.user.rol)) {
      return next(boom.forbidden('Insufficient permissions'));
    }

    return next();
  };
}

module.exports = { checkApiKey, verifyJWT, checkRole, ROLES };
