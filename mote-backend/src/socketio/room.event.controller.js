const { getCurrentPoll } = require('./registries/poll.event.registry');
const { checkJWT } = require('./../helpers/generate-jwt.helper');
const RoomService = require('../services/room.service');
const { InactiveTimeService } = require('../services/inactive-time.service');
const { ROLES } = require('../middlewares/auth.handler');
const { resolveSocketAuth } = require('./socket-auth.helper');
const { normalizeModality } = require('../services/segment-quick-response.service');

const inactiveTimeService = new InactiveTimeService();
const roomService = new RoomService();

const joinRoom = (io, client) => {
  client.on('joinRoom', async (data) => {
    try {
      const { roomCode, token, modality } = data || {};

      const user = await checkJWT(token);
      if (!user) {
        client.emit('error', 'Error join room.');
        client.disconnect();
        return;
      }

      const room = await roomService.exists(roomCode);
      if (!room) {
        client.emit('error', 'Room not found.');
        return;
      }

      const isAdmin = user.rol === ROLES.ADMIN;
      const effectiveUserId = String(user._id);

      client.data = {
        ...(client.data || {}),
        userId: effectiveUserId,
        rol: user.rol,
        roomCode,
        modality: normalizeModality(modality),
      };

      if (isAdmin) {
        client.join(`${roomCode}_AD`);
      } else {
        client.join(roomCode);
        await roomService.addUser(room._id, effectiveUserId);
        await inactiveTimeService.initTimer(effectiveUserId, client, room._id);
      }

      client.emit('success', `Room exist. User ${client.id} authorized.`);
      console.log('Clientes conectados autorizados: ', io.engine.clientsCount);

      if (!isAdmin) {
        const currentPoll = await getCurrentPoll(roomCode);
        if (currentPoll) {
          client.emit('putPolls', currentPoll);
        }
        if (room.currentFlashQuestion) {
          client.emit('putFlashQuestionsAdmin', room.currentFlashQuestion);
        }
      }
    } catch (error) {
      client.emit('error', 'Error join room.');
      console.error('Error in joinRoom:', error.message || error);
    }
  });

  client.on('leaveRoom', async (data) => {
    try {
      const { roomCode, token } = data || {};
      const user = token ? await checkJWT(token) : null;
      const effectiveUserId = user
        ? String(user._id)
        : (client.data && client.data.userId) || '';

      if (roomCode) {
        client.leave(roomCode);
      }
      if (effectiveUserId) {
        await inactiveTimeService.stopTimer(effectiveUserId);
      }
      console.log('evento leaveroom ejecutando');
      client.disconnect();
      console.log('Cliente desconectado: ', client.id);
    } catch (error) {
      console.error('Error in leaveRoom:', error.message || error);
      client.disconnect();
    }
  });

  client.on('adminLeaveRoom', async (data) => {
    try {
      const { roomCode } = data || {};
      const auth = await resolveSocketAuth(client, data);
      if (roomCode && auth && auth.rol === ROLES.ADMIN) {
        try {
          const room = await roomService.exists(roomCode);
          if (room) {
            await roomService.patch(room._id, {
              currentFlashQuestion: '',
              currentPoll: null,
            });
          }
          io.to(roomCode).emit('closeFlashQuestion', 'Flashquestion closed.');
          io.to(roomCode).emit('closePoll', 'Poll closed.');
        } catch (cleanupError) {
          console.error('Error cleaning room state on adminLeaveRoom:', cleanupError.message);
        }
      }
      if (roomCode) {
        client.leave(`${roomCode}_AD`);
      }
      console.log('evento leaveroom ejecutando');
      client.disconnect();
      console.log('Cliente desconectado: ', client.id);
    } catch (error) {
      console.error('Error in adminLeaveRoom:', error.message || error);
    }
  });
};

module.exports = { joinRoom };
