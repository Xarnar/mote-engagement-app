const Joi = require('joi');
Joi.objectId = require('joi-objectid')(Joi);

const getSessionReportByRoomDto = Joi.object({
  roomId: Joi.objectId().required(),
});

const listSessionReportsQueryDto = Joi.object({
  courseId: Joi.objectId().optional(),
});

const updateSessionReportFeedbackDto = Joi.object({
  teacherModifiedNextPlan: Joi.boolean().required(),
});

module.exports = {
  getSessionReportByRoomDto,
  listSessionReportsQueryDto,
  updateSessionReportFeedbackDto,
};
