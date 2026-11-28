const RecordActivityService = require('./../services/record-activity.service');
const recordActivityService = new RecordActivityService();
const { DashboardEmotionsService } = require('../services/dashboard-emotions.service');
const dashboardEmotionsService = new DashboardEmotionsService();
const { DashboardActivityService } = require('../services/dashboard-activity.service');
const dashboardActivityService = new DashboardActivityService();
const RoomService  = require('../services/room.service');
const roomService = new RoomService();


const toPlainActivity = (doc) =>
  doc && typeof doc.toObject === 'function' ? doc.toObject() : doc;

const saveActivity = (io, client) => {
  client.on('saveActivity', async (data) => {
    try {
      const { roomId, activityType, userId } = data || {};
      const effectiveUserId = userId || (client.data && client.data.userId) || '';
      const newActivity = {
        activityType,
        roomId,
        userId: effectiveUserId,
      };
      const savedActivity = await recordActivityService.create(newActivity);
      const emittedActivity = toPlainActivity(savedActivity);
      client.emit('success', `Activity ${activityType} saved. Hello from backend`);

      const room = await roomService.getById(roomId);
      if (room) {
        io.to(`${room.code}_AD`).emit('activityRealTime', emittedActivity);

        const dashboardActivity = await dashboardActivityService.updateDataDashboardActivity(
          roomId,
          effectiveUserId,
          activityType
        );
        if (dashboardActivity) {
          io.to(`${room.code}_AD`).emit('dashboardActivity', dashboardActivity);
          console.log('update dashboard activity: ', dashboardActivity);
        }
      }
    } catch (error) {
      client.emit('error', `Error saving Activity: ${error.message}`);
    }
  });

  client.on('saveActivityComment', async (data) => {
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

      const room = await roomService.getById(roomId);

      if (activityType === 'emotion') {
        const documentEmotions = await dashboardEmotionsService.updateEmotion(
          text,
          effectiveUserId,
          roomId
        );
        if (documentEmotions && room) {
          const emotionsPayload =
            typeof documentEmotions.toObject === 'function'
              ? documentEmotions.toObject()
              : documentEmotions;
          io.to(`${room.code}_AD`).emit('dashboardEmotions', emotionsPayload);
          console.log('update emotion: ', emotionsPayload);
        }
      }

      const savedActivity = await recordActivityService.create(newActivity);
      const emittedActivity = toPlainActivity(savedActivity);
      client.emit('success', `Activity ${activityType} saved. Hello from backend`);

      if (room) {
        console.log('Excecuting saveActivityComment');
        io.to(`${room.code}_AD`).emit('activityCommentRealTime', emittedActivity);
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

  client.on('markAsDone', async (data) => {
    try {
      const { id, done } = data || {};
      if (!id) {
        client.emit('error', 'Missing activity id to mark as done.');
        return;
      }
      await recordActivityService.patch(id, { done: Boolean(done) });
      console.log('Activity marked as done');
    } catch (error) {
      console.log('Error marking activity as done: ', error.message);
      client.emit('error', `Error marking activity as done: ${error.message}`);
    }
  });
};

module.exports = { saveActivity };
