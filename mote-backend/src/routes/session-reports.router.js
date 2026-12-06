const express = require('express');
const router = express.Router();

const SessionReportService = require('../services/session-report.service');
const validatorHandler = require('../middlewares/validator.handler');
const { verifyJWT, checkRole, ROLES } = require('../middlewares/auth.handler');
const {
  getSessionReportByRoomDto,
  updateSessionReportFeedbackDto,
} = require('../dtos/session-report.dtos');

const sessionReportService = new SessionReportService();

// Obtener informe post-sesión de una sala
router.get(
  '/room/:roomId',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  validatorHandler(getSessionReportByRoomDto, 'params'),
  async (req, res, next) => {
    try {
      const { roomId } = req.params;
      const report = await sessionReportService.getByRoomId(roomId);
      res.status(200).json(report);
    } catch (error) {
      next(error);
    }
  }
);

// Registrar feedback del docente (si modificó la planificación siguiente)
router.patch(
  '/room/:roomId/feedback',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  validatorHandler(getSessionReportByRoomDto, 'params'),
  validatorHandler(updateSessionReportFeedbackDto, 'body'),
  async (req, res, next) => {
    try {
      const { roomId } = req.params;
      const { teacherModifiedNextPlan } = req.body;
      const updatedReport = await sessionReportService.updateFeedback(
        roomId,
        teacherModifiedNextPlan
      );
      res.status(200).json(updatedReport);
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
