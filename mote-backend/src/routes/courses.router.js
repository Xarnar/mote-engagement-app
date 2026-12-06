const express = require('express');
const router = express.Router();
const CourseService = require('../services/course.service');
const validatorHandler = require('../middlewares/validator.handler');
const { verifyJWT, checkRole, ROLES } = require('../middlewares/auth.handler');
const {
  createCourseDto,
  getCourseByIdDto,
  listCoursesQueryDto,
} = require('../dtos/course.dtos');

const courseService = new CourseService();

// Crear curso para el docente autenticado
router.post(
  '/',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  validatorHandler(createCourseDto, 'body'),
  async (req, res, next) => {
    try {
      const { name, code, modality, active } = req.body;
      const newCourse = await courseService.create({
        name,
        code,
        modality,
        active,
        teacherId: req.user._id,
      });
      res.status(201).json(newCourse);
    } catch (error) {
      next(error);
    }
  }
);

// Listar cursos del docente autenticado
router.get(
  '/',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  validatorHandler(listCoursesQueryDto, 'query'),
  async (req, res, next) => {
    try {
      const activeFilter =
        req.query.active === undefined
          ? undefined
          : req.query.active === 'true' || req.query.active === true;
      const courses = await courseService.getByTeacher(req.user._id, {
        active: activeFilter,
      });
      res.status(200).json(courses);
    } catch (error) {
      next(error);
    }
  }
);

// Obtener métricas históricas acumuladas de sesiones cerradas previas del curso (prior bayesiano)
router.get(
  '/:id/history',
  verifyJWT,
  checkRole(ROLES.ADMIN),
  validatorHandler(getCourseByIdDto, 'params'),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      await courseService.verifyOwnership(id, req.user._id);
      const history = await courseService.getCourseHistory(id);
      res.status(200).json(history);
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
