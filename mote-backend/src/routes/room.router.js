const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const RoomService = require('../services/room.service');
const { DashboardEmotionsService } = require('../services/dashboard-emotions.service');
const { generateJWT, verifyRawJWT } = require('./../helpers/generate-jwt.helper');
const validatorHandler = require('../middlewares/validator.handler');
const { verifyJWT, checkRole, ROLES } = require('../middlewares/auth.handler');
const {
  createRoomDto,
  updateRoomDto,
  getRoomByIdDto,
  getRoomByObjectIdParamDto,
  checkRoomExistsDto,
} = require('../dtos/room.dtos');

const roomService = new RoomService();
const dashboardEmotionsService = new DashboardEmotionsService();
const { DashboardActivityService } = require('../services/dashboard-activity.service');
const dashboardActivityService = new DashboardActivityService();

const { DashboardPollResponseService } = require('../services/dashboard-poll-response.service');
const dashboardPollResponseService = new DashboardPollResponseService();

// Ruta pública para verificar si una sala existe por PIN (estudiantes)
router.get(
  '/:roomCode/exists',
  validatorHandler(checkRoomExistsDto, 'params'),
  async (req, res, next) => {
    try {
      const { roomCode } = req.params;
      const exists = await roomService.exists(roomCode);
      if (exists) {
        const authHeader = req.headers['authorization'];
        const existingToken =
          authHeader && authHeader.startsWith('Bearer ')
            ? authHeader.slice(7).trim()
            : '';
        const existingPayload = existingToken ? verifyRawJWT(existingToken) : null;

        let userId;
        let token;

        if (
          existingPayload &&
          existingPayload.rol === ROLES.USER &&
          existingPayload.uuid &&
          mongoose.Types.ObjectId.isValid(existingPayload.uuid)
        ) {
          userId = String(existingPayload.uuid);
          if (
            existingPayload.guest === true &&
            String(existingPayload.roomId) === String(exists._id)
          ) {
            token = existingToken;
          } else {
            token = await generateJWT(userId, ROLES.USER, {
              guest: true,
              roomId: String(exists._id),
            });
          }
        } else {
          userId = new mongoose.Types.ObjectId().toString();
          token = await generateJWT(userId, ROLES.USER, {
            guest: true,
            roomId: String(exists._id),
          });
        }

        res.status(200).json({
          ok: true,
          token,
          userId,
          roomId: exists._id,
        });
      } else {
        res.json({
          ok: false,
        });
      }
    } catch (error) {
      next(error);
    }
  }
);

// Ruta para obtener todas las salas
router.get(
  '/',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  async (req, res, next) => {
    try {
      const rooms = await roomService.getAll();
      res.json(rooms);
    } catch (error) {
      next(error);
    }
  }
);

// Ruta para obtener detalles de una sala
router.get(
  '/:roomCode',
  verifyJWT,
  checkRole(ROLES.ADMIN, ROLES.USER),
  validatorHandler(getRoomByObjectIdParamDto, 'params'),
  async (req, res, next) => {
    try {
      const { roomCode } = req.params;
      const roomDetails = await roomService.getDetails(roomCode);

      res.json(roomDetails);
    } catch (error) {
      next(error);
    }
  }
);

// Ruta para crear una nueva sala
router.post(
  '/',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  validatorHandler(createRoomDto, 'body'),
  async (req, res, next) => {
    try {
      const { name, courseId } = req.body;
      const newRoom = courseId
        ? await roomService.create(name, courseId)
        : await roomService.create(name);
      //initialize data for show in dashboard
      await dashboardEmotionsService.create({ roomId: newRoom._id });//init dashboard emotions data
      await dashboardActivityService.createAll(newRoom._id);//init dashboard activity data
      await dashboardPollResponseService.create({ roomId: newRoom._id });//init dashboard poll-responses-engagement

      res.status(201).json(newRoom); // Código de estado 201 para "Created"
    } catch (error) {
      next(error);
    }
  }
);

router.put(
  '/:id',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  validatorHandler(getRoomByIdDto, 'params'),
  validatorHandler(updateRoomDto, 'body'),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const body = req.body;
      const room = await roomService.update(id, body);
      res.status(200).json(room); // Código de estado 200 para "OK"
    } catch (error) {
      next(error);
    }
  }
);

router.patch(
  '/:id',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  validatorHandler(getRoomByIdDto, 'params'),
  validatorHandler(updateRoomDto, 'body'),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const body = req.body;
      const updatedRoom = await roomService.patch(id, body);
      res.status(200).json(updatedRoom); // Código de estado 200 para "OK"
    } catch (error) {
      next(error);
    }
  }
);

// Ruta para eliminar una sala
router.delete(
  '/:roomCode',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  validatorHandler(getRoomByObjectIdParamDto, 'params'),
  async (req, res, next) => {
    try {
      const { roomCode } = req.params;
      dashboardActivityService.clearIntervalByRoomId(roomCode);
      await roomService.deleteRoom(roomCode);
      res.status(200).json({ message: 'Room deleted successfully' });
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
