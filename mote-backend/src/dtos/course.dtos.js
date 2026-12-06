const Joi = require('joi');
Joi.objectId = require('joi-objectid')(Joi);

const { COURSE_MODALITIES } = require('../database/entities/course.entity');

const createCourseDto = Joi.object({
  name: Joi.string().trim().min(1).max(150).required(),
  code: Joi.string().trim().max(50).allow('').optional(),
  modality: Joi.string()
    .valid(...COURSE_MODALITIES)
    .required(),
  active: Joi.boolean().optional(),
});

const getCourseByIdDto = Joi.object({
  id: Joi.objectId().required(),
});

const listCoursesQueryDto = Joi.object({
  active: Joi.boolean().optional(),
});

module.exports = {
  createCourseDto,
  getCourseByIdDto,
  listCoursesQueryDto,
};
