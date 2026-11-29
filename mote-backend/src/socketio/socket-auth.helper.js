const { checkJWT } = require('../helpers/generate-jwt.helper');
const { ROLES } = require('../middlewares/auth.handler');

async function resolveSocketAuth(client, data) {
  if (client && client.data && client.data.userId && client.data.rol) {
    return {
      userId: String(client.data.userId),
      rol: client.data.rol,
    };
  }

  const token =
    (data && typeof data.token === 'string' && data.token) ||
    (client &&
      client.handshake &&
      client.handshake.auth &&
      typeof client.handshake.auth.token === 'string' &&
      client.handshake.auth.token) ||
    '';

  if (token) {
    const user = await checkJWT(token);
    if (user && user._id) {
      const resolved = {
        userId: String(user._id),
        rol: user.rol,
      };
      if (client) {
        client.data = {
          ...(client.data || {}),
          ...resolved,
        };
      }
      return resolved;
    }
  }

  if (client && client.data && (client.data.userId || client.data.rol)) {
    return {
      userId: client.data.userId ? String(client.data.userId) : '',
      rol: client.data.rol || null,
    };
  }

  return null;
}

async function requireAdminSocket(client, data) {
  const auth = await resolveSocketAuth(client, data);
  if (!auth || auth.rol !== ROLES.ADMIN) {
    client.emit('error', 'Unauthorized: ADMIN_ROLE required.');
    return null;
  }
  return auth;
}

async function requireAuthenticatedSocketUser(client, data) {
  const auth = await resolveSocketAuth(client, data);
  if (!auth || !auth.userId) {
    client.emit('error', 'Unauthorized: valid socket session required.');
    return null;
  }
  return auth.userId;
}

module.exports = {
  resolveSocketAuth,
  requireAdminSocket,
  requireAuthenticatedSocketUser,
};
