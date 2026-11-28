const RecordActivityService = require('./../services/record-activity.service');
const recordActivityService = new RecordActivityService();
const RoomService  = require('../services/room.service');
const roomService = new RoomService();
const { DashboardActivityService } = require('../services/dashboard-activity.service');
const dashboardActivityService = new DashboardActivityService();
const sendFlashQuestion = (io, client) => {
  client.on('sendFlashQuestion', async (data) => {
    try {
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
      const { roomId, activityType, text, userId, done } = data || {};
      const effectiveUserId = userId || (client.data && client.data.userId) || '';
      const newActivity = {
        activityType,
        roomId,
        text,
        userId: effectiveUserId,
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
          effectiveUserId,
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


module.exports = { sendFlashQuestion };
