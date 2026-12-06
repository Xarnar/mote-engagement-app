const Joi = require('joi');
Joi.objectId = require('joi-objectid')(Joi);

const id = Joi.objectId();
const name = Joi.string().trim().min(1).max(100);
const status = Joi.boolean();
const endedAt = Joi.date().iso();
const roomCode = Joi.string().trim().min(1).max(20);

const createRoomDto = Joi.object({
  name: name.required(),
  courseId: id.allow(null).optional(),
});

const updateRoomDto = Joi.object({
  name,
  status,
  endedAt,
  courseId: id.allow(null).optional(),
}).min(1);

const getRoomByIdDto = Joi.object({
  id: id.required(),
});

const getRoomByObjectIdParamDto = Joi.object({
  roomCode: id.required(),
});

const checkRoomExistsDto = Joi.object({
  roomCode: roomCode.required(),
});

module.exports = {
  createRoomDto,
  updateRoomDto,
  getRoomByIdDto,
  getRoomByObjectIdParamDto,
  checkRoomExistsDto,
};
