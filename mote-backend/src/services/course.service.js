const boom = require('@hapi/boom');
const Course = require('../database/entities/course.entity');
const SessionReport = require('../database/entities/session-report.entity');

const round4 = (value) => Number(value.toFixed(4));

function extractSegmentQuickMetrics(segment) {
  const qr =
    (segment && segment.rawMetrics && segment.rawMetrics.quickResponses) ||
    (segment && segment.quickResponses) ||
    {};

  const total = Number(qr.total ?? qr.count ?? 0) || 0;
  const incomprehensionCount = Number(qr.incomprehensionCount ?? 0) || 0;
  const negativeAffectCount = Number(qr.negativeAffectCount ?? 0) || 0;
  const type =
    (segment && segment.rawMetrics && segment.rawMetrics.type) ||
    (segment && segment.type) ||
    'unknown';

  return {
    total,
    incomprehensionCount,
    negativeAffectCount,
    type,
  };
}

class CourseService {
  async create({ name, code = '', teacherId, modality, active = true }) {
    const course = new Course({
      name,
      code,
      teacherId,
      modality,
      active,
    });
    return await course.save();
  }

  async getByTeacher(teacherId, { active } = {}) {
    const filter = { teacherId };
    if (typeof active === 'boolean') {
      filter.active = active;
    }
    return await Course.find(filter).sort({ createdAt: -1 });
  }

  async getById(id) {
    return await Course.findById(id);
  }

  async verifyOwnership(courseId, teacherId) {
    const course = await this.getById(courseId);
    if (!course) {
      throw boom.notFound('Course not found');
    }
    if (String(course.teacherId) !== String(teacherId)) {
      throw boom.forbidden('You do not have access to this course');
    }
    return course;
  }

  async getCourseHistory(courseId) {
    const course = await this.getById(courseId);
    if (!course) {
      throw boom.notFound('Course not found');
    }

    const reports = await SessionReport.find({ courseId }).sort({
      sessionNumber: 1,
      generatedAt: 1,
    });

    let totalSegments = 0;
    let totalQuickResponses = 0;
    let incomprehensionCount = 0;
    let negativeAffectCount = 0;
    const bySegmentType = {};
    const sessions = [];

    for (const report of reports) {
      const segments = Array.isArray(report.segmentsAnalysis)
        ? report.segmentsAnalysis
        : [];

      let sessionResponses = 0;
      let sessionIncomprehension = 0;
      let sessionNegativeAffect = 0;

      for (const seg of segments) {
        totalSegments += 1;
        const metrics = extractSegmentQuickMetrics(seg);

        sessionResponses += metrics.total;
        sessionIncomprehension += metrics.incomprehensionCount;
        sessionNegativeAffect += metrics.negativeAffectCount;

        if (!bySegmentType[metrics.type]) {
          bySegmentType[metrics.type] = {
            segmentCount: 0,
            totalQuickResponses: 0,
            incomprehensionCount: 0,
            negativeAffectCount: 0,
            incomprehensionRate: null,
            negativeAffectRate: null,
          };
        }

        bySegmentType[metrics.type].segmentCount += 1;
        bySegmentType[metrics.type].totalQuickResponses += metrics.total;
        bySegmentType[metrics.type].incomprehensionCount += metrics.incomprehensionCount;
        bySegmentType[metrics.type].negativeAffectCount += metrics.negativeAffectCount;
      }

      totalQuickResponses += sessionResponses;
      incomprehensionCount += sessionIncomprehension;
      negativeAffectCount += sessionNegativeAffect;

      sessions.push({
        reportId: report._id,
        roomId: report.roomId,
        sessionNumber: report.sessionNumber,
        generatedAt: report.generatedAt,
        segmentCount: segments.length,
        totalQuickResponses: sessionResponses,
        incomprehensionCount: sessionIncomprehension,
        incomprehensionRate:
          sessionResponses > 0 ? round4(sessionIncomprehension / sessionResponses) : null,
        negativeAffectCount: sessionNegativeAffect,
        negativeAffectRate:
          sessionResponses > 0 ? round4(sessionNegativeAffect / sessionResponses) : null,
        teacherModifiedNextPlan: report.teacherModifiedNextPlan ?? null,
      });
    }

    for (const entry of Object.values(bySegmentType)) {
      if (entry.totalQuickResponses > 0) {
        entry.incomprehensionRate = round4(
          entry.incomprehensionCount / entry.totalQuickResponses
        );
        entry.negativeAffectRate = round4(
          entry.negativeAffectCount / entry.totalQuickResponses
        );
      }
    }

    const compAlpha = 1 + incomprehensionCount;
    const compBeta = 1 + Math.max(0, totalQuickResponses - incomprehensionCount);
    const affAlpha = 1 + negativeAffectCount;
    const affBeta = 1 + Math.max(0, totalQuickResponses - negativeAffectCount);

    return {
      courseId: course._id,
      courseName: course.name,
      courseCode: course.code || '',
      modality: course.modality,
      closedSessionsCount: reports.length,
      totals: {
        totalSegments,
        totalQuickResponses,
        incomprehensionCount,
        negativeAffectCount,
        incomprehensionRate:
          totalQuickResponses > 0
            ? round4(incomprehensionCount / totalQuickResponses)
            : null,
        negativeAffectRate:
          totalQuickResponses > 0
            ? round4(negativeAffectCount / totalQuickResponses)
            : null,
      },
      bayesianPrior: {
        comprehension: {
          alpha: compAlpha,
          beta: compBeta,
          successes: incomprehensionCount,
          trials: totalQuickResponses,
          meanRate: round4(compAlpha / (compAlpha + compBeta)),
        },
        affective: {
          alpha: affAlpha,
          beta: affBeta,
          successes: negativeAffectCount,
          trials: totalQuickResponses,
          meanRate: round4(affAlpha / (affAlpha + affBeta)),
        },
      },
      bySegmentType,
      sessions,
    };
  }
}

module.exports = CourseService;
