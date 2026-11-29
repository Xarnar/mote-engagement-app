const RecordActivityService = require('./../services/record-activity.service');
const recordActivityService = new RecordActivityService();
const RoomService = require('../services/room.service');
const roomService = new RoomService();
const { DashboardActivityService } = require('../services/dashboard-activity.service');
const dashboardActivityService = new DashboardActivityService();
const {
  requireAdminSocket,
  requireAuthenticatedSocketUser,
} = require('./socket-auth.helper');

const sendFlashQuestion = (io, client) => {
  client.on('sendFlashQuestion', async (data) => {
    try {
      const adminAuth = await requireAdminSocket(client, data);
      if (!adminAuth) {
        return;
      }

      const { roomId, roomCode, question } = data || {};
      if (!roomCode || typeof question !== 'string' || !question.trim()) {
        client.emit('error', 'Missing roomCode or question.');
        return;
      }

      const trimmedQuestion = question.trim();
      if (roomId) {
        await roomService.patch(roomId, { currentFlashQuestion: trimmedQuestion });
      } else {
        const room = await roomService.exists(roomCode);
        if (room) {
          await roomService.patch(room._id, { currentFlashQuestion: trimmedQuestion });
        }
      }

      console.log('sendFlashQuestion', data);
      io.to(roomCode).emit('putFlashQuestionsAdmin', trimmedQuestion);
      io.to(roomCode).emit('success', 'Flashquestions send success.');
    } catch (error) {
      console.error('Error sending flashquestion:', error.message);
      client.emit('error', `Error sending flashquestion. Stack: ' ${error.message}`);
    }
  });

  client.on('saveActivityFlashAnswer', async (data) => {
    console.log('saveActivityFlashAnswer');
    try {
      const authenticatedUserId = await requireAuthenticatedSocketUser(client, data);
      if (!authenticatedUserId) {
        return;
      }

      const { roomId, activityType, text, done } = data || {};
      const newActivity = {
        activityType,
        roomId,
        text,
        userId: authenticatedUserId,
        done: Boolean(done),
      };
      console.log('newActivityFlashAnswer', newActivity);

      const savedActivity = await recordActivityService.create(newActivity);
      const emittedActivity =
        savedActivity && typeof savedActivity.toObject === 'function'
          ? savedActivity.toObject()
          : savedActivity;

      client.emit('success', `Activity ${activityType} saved. Hello from backend`);

      const room = await roomService.getById(roomId);
      if (room) {
        console.log('Excecuting saveActivityFlashAnswer');
        io.to(`${room.code}_AD`).emit('activityFlashquestionRealTime', emittedActivity);
        const dashboardActivity = await dashboardActivityService.updateDataDashboardActivity(
          roomId,
          authenticatedUserId,
          activityType
        );
        if (dashboardActivity) {
          io.to(`${room.code}_AD`).emit('dashboardActivity', dashboardActivity);
        }
      }
    } catch (error) {
      client.emit('error', `Error saving Activity: ${error.message}`);
    }
  });
};

const closeFlashQuestion = (io, client) => {
  client.on('closeFlashQuestion', async (data) => {
    try {
      const adminAuth = await requireAdminSocket(client, data);
      if (!adminAuth) {
        return;
      }

      const { roomId, roomCode } = data || {};
      const targetRoomCode = roomCode || (client.data && client.data.roomCode) || '';
      if (!roomId && !targetRoomCode) {
        client.emit('error', 'Missing roomCode or roomId.');
        return;
      }

      let resolvedRoomCode = targetRoomCode;
      if (roomId) {
        const updatedRoom = await roomService.patch(roomId, { currentFlashQuestion: '' });
        if (!resolvedRoomCode && updatedRoom && updatedRoom.code) {
          resolvedRoomCode = updatedRoom.code;
        }
      } else {
        const room = await roomService.exists(targetRoomCode);
        if (room) {
          await roomService.patch(room._id, { currentFlashQuestion: '' });
        }
      }

      if (resolvedRoomCode) {
        io.to(resolvedRoomCode).emit('closeFlashQuestion', 'Flashquestion closed.');
      }
    } catch (error) {
      console.error('Error closing flashquestion:', error.message);
      client.emit('error', `Error closing flashquestion. Stack: ${error.message}`);
    }
  });
};

module.exports = { sendFlashQuestion, closeFlashQuestion };
