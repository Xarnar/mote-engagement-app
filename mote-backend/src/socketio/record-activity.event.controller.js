const RecordActivityService = require('./../services/record-activity.service');
const recordActivityService = new RecordActivityService();
const { DashboardEmotionsService } = require('../services/dashboard-emotions.service');
const dashboardEmotionsService = new DashboardEmotionsService();
const { DashboardActivityService } = require('../services/dashboard-activity.service');
const dashboardActivityService = new DashboardActivityService();
const RoomService = require('../services/room.service');
const roomService = new RoomService();
const SessionPlanService = require('../services/session-plan.service');
const sessionPlanService = new SessionPlanService();
const { normalizeModality } = require('../services/segment-quick-response.service');
const {
  requireAdminSocket,
  requireAuthenticatedSocketUser,
} = require('./socket-auth.helper');

const toPlainActivity = (doc) =>
  doc && typeof doc.toObject === 'function' ? doc.toObject() : doc;

const saveActivity = (io, client) => {
  client.on('saveActivity', async (data) => {
    try {
      const authenticatedUserId = await requireAuthenticatedSocketUser(client, data);
      if (!authenticatedUserId) {
        return;
      }

      const { roomId, activityType, modality } = data || {};
      const segmentIndex = await sessionPlanService.getActiveSegmentIndex(roomId);
      const resolvedModality = normalizeModality(
        modality || (client.data && client.data.modality)
      );

      const newActivity = {
        activityType,
        roomId,
        userId: authenticatedUserId,
        segmentIndex,
        modality: resolvedModality,
      };
      const savedActivity = await recordActivityService.create(newActivity);
      const emittedActivity = toPlainActivity(savedActivity);
      client.emit('success', `Activity ${activityType} saved. Hello from backend`);

      const room = await roomService.getById(roomId);
      if (room) {
        io.to(`${room.code}_AD`).emit('activityRealTime', emittedActivity);

        const dashboardActivity = await dashboardActivityService.updateDataDashboardActivity(
          roomId,
          authenticatedUserId,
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
      const authenticatedUserId = await requireAuthenticatedSocketUser(client, data);
      if (!authenticatedUserId) {
        return;
      }

      const { roomId, activityType, text, done, modality } = data || {};
      const segmentIndex = await sessionPlanService.getActiveSegmentIndex(roomId);
      const resolvedModality = normalizeModality(
        modality || (client.data && client.data.modality)
      );

      const newActivity = {
        activityType,
        roomId,
        text,
        userId: authenticatedUserId,
        done: Boolean(done),
        segmentIndex,
        modality: resolvedModality,
      };

      const room = await roomService.getById(roomId);

      if (activityType === 'emotion') {
        const documentEmotions = await dashboardEmotionsService.updateEmotion(
          text,
          authenticatedUserId,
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

  client.on('markAsDone', async (data) => {
    try {
      const adminAuth = await requireAdminSocket(client, data);
      if (!adminAuth) {
        return;
      }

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
