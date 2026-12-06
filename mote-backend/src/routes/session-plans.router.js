const express = require('express');
const boom = require('@hapi/boom');
const router = express.Router();

const CourseService = require('../services/course.service');
const RoomService = require('../services/room.service');
const SessionPlanService = require('../services/session-plan.service');
const { DashboardEmotionsService } = require('../services/dashboard-emotions.service');
const { DashboardActivityService } = require('../services/dashboard-activity.service');
const { DashboardPollResponseService } = require('../services/dashboard-poll-response.service');
const validatorHandler = require('../middlewares/validator.handler');
const { verifyJWT, checkRole, ROLES } = require('../middlewares/auth.handler');
const {
  createSessionPlanDto,
  getSessionPlanByRoomDto,
} = require('../dtos/session-plan.dtos');

const courseService = new CourseService();
const roomService = new RoomService();
const sessionPlanService = new SessionPlanService();
const dashboardEmotionsService = new DashboardEmotionsService();
const dashboardActivityService = new DashboardActivityService();
const dashboardPollResponseService = new DashboardPollResponseService();

// Crear sala + SessionPlan vinculado a courseId, o asociar un plan a un roomId existente
router.post(
  '/',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  validatorHandler(createSessionPlanDto, 'body'),
  async (req, res, next) => {
    try {
      const { courseId, roomId, roomName, name, segments } = req.body;

      await courseService.verifyOwnership(courseId, req.user._id);

      let room;
      if (roomId) {
        room = await roomService.getById(roomId);
        if (!room) {
          throw boom.notFound('Room not found');
        }
        if (!room.courseId || String(room.courseId) !== String(courseId)) {
          room = await roomService.patch(room._id, { courseId });
        }
      } else {
        const effectiveRoomName = roomName || name;
        room = await roomService.create(effectiveRoomName, courseId);
        await dashboardEmotionsService.create({ roomId: room._id });
        await dashboardActivityService.createAll(room._id);
        await dashboardPollResponseService.create({ roomId: room._id });
      }

      const sessionPlan = await sessionPlanService.create({
        roomId: room._id,
        courseId,
        teacherId: req.user._id,
        segments,
      });

      res.status(201).json({
        room,
        sessionPlan,
      });
    } catch (error) {
      next(error);
    }
  }
);

// Obtener planificación y estado de segmentos de una sala
router.get(
  '/room/:roomId',
  verifyJWT,
  checkRole(ROLES.ADMIN, ROLES.USER),
  validatorHandler(getSessionPlanByRoomDto, 'params'),
  async (req, res, next) => {
    try {
      const { roomId } = req.params;
      const sessionPlan = await sessionPlanService.getByRoomId(roomId);
      if (!sessionPlan) {
        throw boom.notFound('Session plan not found for room');
      }
      res.status(200).json(sessionPlan);
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
