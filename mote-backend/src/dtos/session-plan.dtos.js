const Joi = require('joi');
Joi.objectId = require('joi-objectid')(Joi);

const { SEGMENT_TYPES } = require('../database/entities/session-plan.entity');

const segmentItemDto = Joi.object({
  order: Joi.number().integer().min(0).required(),
  title: Joi.string().trim().min(1).max(200).required(),
  type: Joi.string()
    .valid(...SEGMENT_TYPES)
    .required(),
  plannedDurationMin: Joi.number().positive().max(300).required(),
  objective: Joi.string().trim().max(500).allow('').default(''),
  anticipatedDifficulty: Joi.boolean().default(false),
});

const createSessionPlanDto = Joi.object({
  courseId: Joi.objectId().required(),
  roomId: Joi.objectId().optional(),
  roomName: Joi.string().trim().min(1).max(100).optional(),
  name: Joi.string().trim().min(1).max(100).optional(),
  segments: Joi.array().items(segmentItemDto).min(1).required(),
}).or('roomId', 'roomName', 'name');

const getSessionPlanByRoomDto = Joi.object({
  roomId: Joi.objectId().required(),
});

module.exports = {
  segmentItemDto,
  createSessionPlanDto,
  getSessionPlanByRoomDto,
};
