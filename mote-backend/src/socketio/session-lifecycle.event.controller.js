const RoomService = require('../services/room.service');
const SessionPlanService = require('../services/session-plan.service');
const SegmentQuickResponseService = require('../services/segment-quick-response.service');
const { normalizeModality } = require('../services/segment-quick-response.service');
const SessionReportService = require('../services/session-report.service');
const { DashboardActivityService } = require('../services/dashboard-activity.service');
const { InactiveTimeService } = require('../services/inactive-time.service');
const {
  requireAdminSocket,
  requireAuthenticatedSocketUser,
} = require('./socket-auth.helper');

const roomService = new RoomService();
const sessionPlanService = new SessionPlanService();
const segmentQuickResponseService = new SegmentQuickResponseService();
const sessionReportService = new SessionReportService();
const dashboardActivityService = new DashboardActivityService();
const inactiveTimeService = new InactiveTimeService();

const toPlain = (doc) =>
  doc && typeof doc.toObject === 'function' ? doc.toObject() : doc;

async function resolveRoomFromPayload(data, client) {
  const { roomId, roomCode } = data || {};
  if (roomId) {
    const byId = await roomService.getById(roomId);
    if (byId) {
      return byId;
    }
  }
  const effectiveCode = roomCode || (client && client.data && client.data.roomCode) || '';
  if (effectiveCode) {
    return await roomService.exists(effectiveCode);
  }
  return null;
}

const registerSessionLifecycleEvents = (io, client) => {
  const handleSegmentTransition = async (mode, data) => {
    try {
      const adminAuth = await requireAdminSocket(client, data);
      if (!adminAuth) {
        return;
      }

      const room = await resolveRoomFromPayload(data, client);
      if (!room) {
        client.emit('error', 'Room not found.');
        return;
      }

      const targetIndex =
        data && typeof data.segmentIndex === 'number' ? data.segmentIndex : undefined;

      const { plan, previousSegment, currentSegment } =
        await sessionPlanService.transitionSegment(room._id, {
          targetIndex,
          mode,
        });

      const plainPlan = toPlain(plan);
      const payload = {
        roomId: String(room._id),
        roomCode: room.code,
        currentSegmentIndex: plainPlan.currentSegmentIndex,
        previousSegment,
        currentSegment,
        segments: plainPlan.segments,
      };

      io.to(room.code).emit('segmentChanged', payload);
      io.to(`${room.code}_AD`).emit('segmentChanged', payload);
    } catch (error) {
      console.error(`Error in ${mode}Segment:`, error.message);
      client.emit('error', `Error changing segment: ${error.message}`);
    }
  };

  client.on('startSegment', async (data) => {
    await handleSegmentTransition('start', data);
  });

  client.on('nextSegment', async (data) => {
    await handleSegmentTransition('next', data);
  });

  client.on('triggerQuickPoll', async (data) => {
    try {
      const adminAuth = await requireAdminSocket(client, data);
      if (!adminAuth) {
        return;
      }

      const room = await resolveRoomFromPayload(data, client);
      if (!room) {
        client.emit('error', 'Room not found.');
        return;
      }

      let segmentIndex =
        data && Number.isInteger(data.segmentIndex) ? data.segmentIndex : null;
      let segmentTitle =
        data && typeof data.segmentTitle === 'string' ? data.segmentTitle.trim() : '';

      if (segmentIndex === null || !segmentTitle) {
        const plan = await sessionPlanService.getByRoomId(room._id);
        if (plan) {
          if (segmentIndex === null && typeof plan.currentSegmentIndex === 'number') {
            segmentIndex = plan.currentSegmentIndex;
          }
          if (
            !segmentTitle &&
            segmentIndex !== null &&
            segmentIndex >= 0 &&
            Array.isArray(plan.segments) &&
            plan.segments[segmentIndex]
          ) {
            segmentTitle = plan.segments[segmentIndex].title || '';
          }
        }
      }

      if (segmentIndex === null || segmentIndex < 0) {
        client.emit('error', 'No active segment available for quick poll.');
        return;
      }

      io.to(room.code).emit('openQuickPoll', {
        roomId: String(room._id),
        segmentIndex,
        segmentTitle,
      });
      client.emit('success', 'Quick poll triggered.');
    } catch (error) {
      console.error('Error in triggerQuickPoll:', error.message);
      client.emit('error', `Error triggering quick poll: ${error.message}`);
    }
  });

  client.on('submitQuickPoll', async (data) => {
    try {
      const authenticatedUserId = await requireAuthenticatedSocketUser(client, data);
      if (!authenticatedUserId) {
        return;
      }

      const room = await resolveRoomFromPayload(data, client);
      if (!room) {
        client.emit('error', 'Room not found.');
        return;
      }

      const { segmentIndex, comprehension, affective, modality } = data || {};
      if (!Number.isInteger(segmentIndex) || segmentIndex < 0) {
        client.emit('error', 'Invalid segmentIndex.');
        return;
      }
      if (![0, 1].includes(comprehension) || ![0, 1].includes(affective)) {
        client.emit('error', 'comprehension and affective must be 0 or 1.');
        return;
      }

      const resolvedModality = normalizeModality(
        modality || (client.data && client.data.modality)
      );

      await segmentQuickResponseService.upsertResponse({
        roomId: room._id,
        segmentIndex,
        userId: authenticatedUserId,
        modality: resolvedModality,
        comprehension,
        affective,
      });

      const summary = await segmentQuickResponseService.getSegmentSummary(
        room._id,
        segmentIndex
      );

      const progressPayload = {
        ...summary,
        connectedCount: Array.isArray(room.users) ? room.users.length : 0,
      };

      io.to(`${room.code}_AD`).emit('quickPollProgress', progressPayload);
      client.emit('success', 'Quick poll response saved.');
    } catch (error) {
      console.error('Error in submitQuickPoll:', error.message);
      client.emit('error', `Error submitting quick poll: ${error.message}`);
    }
  });

  client.on('endSession', async (data) => {
    try {
      const adminAuth = await requireAdminSocket(client, data);
      if (!adminAuth) {
        return;
      }

      const room = await resolveRoomFromPayload(data, client);
      if (!room) {
        client.emit('error', 'Room not found.');
        return;
      }

      const endedAt = new Date();
      const closedPlan = await sessionPlanService.closeActiveSegment(room._id, endedAt);

      const updatedRoom = await roomService.patch(room._id, {
        status: false,
        endedAt,
        currentPoll: null,
        currentFlashQuestion: '',
      });

      dashboardActivityService.clearIntervalByRoomId(room._id);
      await inactiveTimeService.stopTimersByRoomId(room._id);

      const { saved, report } = await sessionReportService.finalizeAndSaveReport({
        room: updatedRoom || { ...toPlain(room), status: false, endedAt },
        sessionPlan: closedPlan,
        endedAt,
      });

      const plainReport = toPlain(report);

      io.to(room.code).emit('sessionEnded', {
        roomId: String(room._id),
        roomCode: room.code,
        status: false,
        endedAt,
        sessionNumber: plainReport.sessionNumber,
        message: 'Session ended.',
      });

      io.to(`${room.code}_AD`).emit('sessionEnded', {
        roomId: String(room._id),
        roomCode: room.code,
        status: false,
        endedAt,
        reportSaved: saved,
        report: plainReport,
      });
    } catch (error) {
      console.error('Error in endSession:', error.message);
      client.emit('error', `Error ending session: ${error.message}`);
    }
  });
};

module.exports = { registerSessionLifecycleEvents };
