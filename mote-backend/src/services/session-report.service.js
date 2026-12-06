const boom = require('@hapi/boom');
const config = require('../config/config');
const SessionReport = require('../database/entities/session-report.entity');
const { RecordActivity } = require('../database/entities/record-activity.entity');
const SegmentQuickResponse = require('../database/entities/segment-quick-response.entity');
const { STUDENT_MODALITIES } = require('../database/entities/segment-quick-response.entity');
const CourseService = require('./course.service');
const { normalizeModality } = require('./segment-quick-response.service');

const NEGATIVE_EMOTIONS = new Set(['sad', 'angry', 'afraid']);
const POSITIVE_EMOTIONS = new Set(['happy', 'surprised']);

const round4 = (value) => Number(Number(value).toFixed(4));
const round2 = (value) => Number(Number(value).toFixed(2));
const pct = (rate) => `${(rate * 100).toFixed(1)}%`;
const toPlain = (doc) =>
  doc && typeof doc.toObject === 'function' ? doc.toObject() : doc ? { ...doc } : doc;

function summarizeReportSegments(segmentsAnalysis = []) {
  const segments = Array.isArray(segmentsAnalysis) ? segmentsAnalysis : [];
  let totalQuickResponses = 0;
  let incomprehensionCount = 0;
  let negativeAffectCount = 0;
  let alertSegmentsCount = 0;
  let okSegmentsCount = 0;
  let insufficientSegmentsCount = 0;

  for (const seg of segments) {
    const qr =
      (seg && seg.rawMetrics && seg.rawMetrics.quickResponses) ||
      (seg && seg.quickResponses) ||
      {};
    const n = Number(qr.total ?? qr.count ?? 0) || 0;
    const incomp = Number(qr.incomprehensionCount ?? 0) || 0;
    const negAff = Number(qr.negativeAffectCount ?? 0) || 0;

    totalQuickResponses += n;
    incomprehensionCount += incomp;
    negativeAffectCount += negAff;

    let classification =
      (seg && seg.analytics && seg.analytics.classification) ||
      (seg && seg.classification) ||
      null;
    if (!classification) {
      if (n < 5) {
        classification = 'datos_insuficientes';
      } else if (seg && seg.analytics && seg.analytics.riskLevel === 'high') {
        classification = 'atencion_sugerida';
      } else {
        classification = 'sin_alertas';
      }
    }

    if (classification === 'atencion_sugerida') {
      alertSegmentsCount += 1;
    } else if (classification === 'datos_insuficientes') {
      insufficientSegmentsCount += 1;
    } else {
      okSegmentsCount += 1;
    }
  }

  let overallStatus = 'datos_insuficientes';
  if (alertSegmentsCount > 0) {
    overallStatus = 'atencion_sugerida';
  } else if (okSegmentsCount > 0) {
    overallStatus = 'sin_alertas';
  }

  return {
    segmentCount: segments.length,
    totalQuickResponses,
    incomprehensionCount,
    incomprehensionRate:
      totalQuickResponses > 0 ? round4(incomprehensionCount / totalQuickResponses) : null,
    negativeAffectCount,
    negativeAffectRate:
      totalQuickResponses > 0 ? round4(negativeAffectCount / totalQuickResponses) : null,
    alertSegmentsCount,
    okSegmentsCount,
    insufficientSegmentsCount,
    overallStatus,
  };
}

function createEmptyModalityStats() {
  return {
    quickResponsesCount: 0,
    incomprehensionCount: 0,
    incomprehensionRate: 0,
    negativeAffectCount: 0,
    negativeAffectRate: 0,
    activitiesCount: 0,
    uniqueParticipants: 0,
  };
}

function aggregateRoomData({
  room,
  sessionPlan = null,
  quickResponses = [],
  activities = [],
  course = null,
  courseHistory = null,
}) {
  const connectedUserIds = new Set();
  if (room && Array.isArray(room.users)) {
    for (const uid of room.users) {
      if (uid) connectedUserIds.add(String(uid));
    }
  }
  for (const qr of quickResponses) {
    if (qr && qr.userId) connectedUserIds.add(String(qr.userId));
  }
  for (const act of activities) {
    if (act && act.userId) connectedUserIds.add(String(act.userId));
  }
  const connectedCount = connectedUserIds.size;

  const planSegments =
    sessionPlan && Array.isArray(sessionPlan.segments) && sessionPlan.segments.length > 0
      ? sessionPlan.segments
      : [
          {
            order: 0,
            title: (room && room.name) || 'Sesión general',
            type: 'exposicion',
            plannedDurationMin: 0,
            objective: '',
            anticipatedDifficulty: false,
            status: 'completed',
            startedAt: room ? room.createdAt || null : null,
            endedAt: room ? room.endedAt || null : null,
            actualDurationMin: null,
          },
        ];

  const segmentsRaw = planSegments.map((seg, idx) => {
    const segResponses = quickResponses.filter((qr) => qr.segmentIndex === idx);
    const segActivities = activities.filter((act) =>
      planSegments.length === 1 && !sessionPlan
        ? act.segmentIndex === idx || act.segmentIndex === null || act.segmentIndex === undefined
        : act.segmentIndex === idx
    );

    const modalityBreakdown = {};
    const modalityParticipants = {};
    for (const mod of STUDENT_MODALITIES) {
      modalityBreakdown[mod] = createEmptyModalityStats();
      modalityParticipants[mod] = new Set();
    }

    let incomprehensionCount = 0;
    let negativeAffectCount = 0;

    for (const qr of segResponses) {
      const mod = normalizeModality(qr.modality);
      modalityBreakdown[mod].quickResponsesCount += 1;
      if (qr.userId) modalityParticipants[mod].add(String(qr.userId));

      if (qr.comprehension === 1) {
        incomprehensionCount += 1;
        modalityBreakdown[mod].incomprehensionCount += 1;
      }
      if (qr.affective === 1) {
        negativeAffectCount += 1;
        modalityBreakdown[mod].negativeAffectCount += 1;
      }
    }

    const byType = {};
    const activeUsers = new Set();
    let negativeEmotionsCount = 0;
    let positiveEmotionsCount = 0;

    for (const act of segActivities) {
      const mod = normalizeModality(act.modality);
      modalityBreakdown[mod].activitiesCount += 1;
      if (act.userId) {
        activeUsers.add(String(act.userId));
        modalityParticipants[mod].add(String(act.userId));
      }
      const actType = act.activityType || 'unknown';
      byType[actType] = (byType[actType] || 0) + 1;

      if (actType === 'emotion' && typeof act.text === 'string') {
        const emo = act.text.trim().toLowerCase();
        if (NEGATIVE_EMOTIONS.has(emo)) negativeEmotionsCount += 1;
        if (POSITIVE_EMOTIONS.has(emo)) positiveEmotionsCount += 1;
      }
    }

    for (const mod of STUDENT_MODALITIES) {
      const stats = modalityBreakdown[mod];
      stats.uniqueParticipants = modalityParticipants[mod].size;
      if (stats.quickResponsesCount > 0) {
        stats.incomprehensionRate = round4(
          stats.incomprehensionCount / stats.quickResponsesCount
        );
        stats.negativeAffectRate = round4(
          stats.negativeAffectCount / stats.quickResponsesCount
        );
      }
    }

    const totalResponses = segResponses.length;

    return {
      segmentIndex: idx,
      order: seg.order ?? idx,
      title: seg.title,
      type: seg.type,
      plannedDurationMin: seg.plannedDurationMin ?? null,
      actualDurationMin: seg.actualDurationMin ?? null,
      objective: seg.objective || '',
      anticipatedDifficulty: Boolean(seg.anticipatedDifficulty),
      status: seg.status || 'completed',
      startedAt: seg.startedAt || null,
      endedAt: seg.endedAt || null,
      connectedCount,
      quickResponses: {
        total: totalResponses,
        responseRate: connectedCount > 0 ? round4(totalResponses / connectedCount) : 0,
        incomprehensionCount,
        incomprehensionRate:
          totalResponses > 0 ? round4(incomprehensionCount / totalResponses) : 0,
        negativeAffectCount,
        negativeAffectRate:
          totalResponses > 0 ? round4(negativeAffectCount / totalResponses) : 0,
      },
      modalityBreakdown,
      activities: {
        total: segActivities.length,
        uniqueActiveUsers: activeUsers.size,
        byType,
        negativeEmotionsCount,
        positiveEmotionsCount,
      },
    };
  });

  return {
    roomId: room ? String(room._id) : null,
    courseId: course
      ? String(course._id)
      : sessionPlan && sessionPlan.courseId
      ? String(sessionPlan.courseId)
      : room && room.courseId
      ? String(room.courseId)
      : null,
    course: course
      ? {
          id: String(course._id),
          name: course.name,
          code: course.code || '',
          modality: course.modality,
        }
      : null,
    connectedCount,
    courseHistory,
    segments: segmentsRaw,
  };
}

function buildLocalFallbackAnalysis({
  sessionNumber,
  course = null,
  segmentsRaw = [],
  courseHistory = null,
}) {
  const priorComp = (courseHistory &&
    courseHistory.bayesianPrior &&
    courseHistory.bayesianPrior.comprehension) || { alpha: 1, beta: 1 };
  const priorAff = (courseHistory &&
    courseHistory.bayesianPrior &&
    courseHistory.bayesianPrior.affective) || { alpha: 1, beta: 1 };

  const segmentsAnalysis = segmentsRaw.map((seg) => {
    const n = seg.quickResponses.total;
    const kComp = seg.quickResponses.incomprehensionCount;
    const kAff = seg.quickResponses.negativeAffectCount;

    const postCompAlpha = priorComp.alpha + kComp;
    const postCompBeta = priorComp.beta + Math.max(0, n - kComp);
    const posteriorIncomprehension = round4(postCompAlpha / (postCompAlpha + postCompBeta));

    const postAffAlpha = priorAff.alpha + kAff;
    const postAffBeta = priorAff.beta + Math.max(0, n - kAff);
    const posteriorNegativeAffect = round4(postAffAlpha / (postAffAlpha + postAffBeta));

    let riskLevel = 'low';
    if (posteriorIncomprehension >= 0.4 || posteriorNegativeAffect >= 0.4) {
      riskLevel = 'high';
    } else if (posteriorIncomprehension >= 0.25 || posteriorNegativeAffect >= 0.25) {
      riskLevel = 'medium';
    }

    const aula = seg.modalityBreakdown.aula;
    const distancia = seg.modalityBreakdown.distancia;
    const modalityGap =
      aula &&
      distancia &&
      aula.quickResponsesCount > 0 &&
      distancia.quickResponsesCount > 0
        ? {
            incomprehensionDelta: round4(
              distancia.incomprehensionRate - aula.incomprehensionRate
            ),
            negativeAffectDelta: round4(
              distancia.negativeAffectRate - aula.negativeAffectRate
            ),
          }
        : null;

    const durationDeltaMin =
      typeof seg.actualDurationMin === 'number' &&
      typeof seg.plannedDurationMin === 'number'
        ? round2(seg.actualDurationMin - seg.plannedDurationMin)
        : null;

    return {
      segmentIndex: seg.segmentIndex,
      title: seg.title,
      type: seg.type,
      rawMetrics: seg,
      analytics: {
        source: 'local_fallback',
        posteriorIncomprehension,
        posteriorNegativeAffect,
        riskLevel,
        modalityGap,
        durationDeltaMin,
      },
    };
  });

  const totalResponses = segmentsRaw.reduce((acc, s) => acc + s.quickResponses.total, 0);
  const totalIncomprehension = segmentsRaw.reduce(
    (acc, s) => acc + s.quickResponses.incomprehensionCount,
    0
  );
  const totalNegativeAffect = segmentsRaw.reduce(
    (acc, s) => acc + s.quickResponses.negativeAffectCount,
    0
  );

  const courseLabel = course && course.name ? ` del curso "${course.name}"` : '';
  const parts = [
    `Sesión #${sessionNumber}${courseLabel} finalizada con ${segmentsRaw.length} segmento(s) analizado(s) y ${totalResponses} respuesta(s) rápida(s) registrada(s).`,
  ];

  if (totalResponses > 0) {
    const overallIncompRate = totalIncomprehension / totalResponses;
    const overallNegAffRate = totalNegativeAffect / totalResponses;
    parts.push(
      `Tasa global de incomprensión: ${pct(overallIncompRate)} (${totalIncomprehension}/${totalResponses}); afecto negativo: ${pct(overallNegAffRate)} (${totalNegativeAffect}/${totalResponses}).`
    );

    const worstSegment = [...segmentsAnalysis].sort(
      (a, b) =>
        b.rawMetrics.quickResponses.incomprehensionRate -
        a.rawMetrics.quickResponses.incomprehensionRate
    )[0];

    if (worstSegment && worstSegment.rawMetrics.quickResponses.total > 0) {
      parts.push(
        `El segmento con mayor incomprensión reportada fue "${worstSegment.title}" (${pct(worstSegment.rawMetrics.quickResponses.incomprehensionRate)}).`
      );
    }
  } else {
    parts.push(
      'No se registraron respuestas rápidas durante la sesión; el resumen se generó con métricas base de actividad.'
    );
  }

  const footnote =
    'Nota: estas estimaciones y sugerencias orientan la reflexión docente y no sustituyen su criterio pedagógico.';

  return {
    segmentsAnalysis,
    narrativeText: `${parts.join(' ')}\n\n${footnote}`,
    narrativeSource: 'template',
    passedVerification: true,
  };
}

class SessionReportService {
  constructor() {
    this.courseService = new CourseService();
  }

  async attachCourseInfo(report) {
    const plain = toPlain(report);
    if (!plain || !plain.courseId) {
      return plain;
    }
    try {
      const course = await this.courseService.getById(plain.courseId);
      if (course) {
        plain.courseName = course.name;
        plain.courseCode = course.code || '';
        plain.courseModality = course.modality || null;
      }
    } catch (_err) {
      // Do not block report retrieval if course metadata lookup fails
    }
    return plain;
  }

  async listByTeacher(teacherId, { courseId } = {}) {
    let courses = [];
    if (courseId) {
      const owned = await this.courseService.verifyOwnership(courseId, teacherId);
      courses = [owned];
    } else {
      courses = await this.courseService.getByTeacher(teacherId);
    }

    if (!Array.isArray(courses) || courses.length === 0) {
      return [];
    }

    const courseMap = new Map();
    const courseIds = [];
    for (const c of courses) {
      const cid = c._id || c.id;
      if (cid) {
        courseMap.set(String(cid), c);
        courseIds.push(cid);
      }
    }

    const reports = await SessionReport.find({
      courseId: { $in: courseIds },
    }).sort({ generatedAt: -1, sessionNumber: -1 });

    return reports.map((report) => {
      const plain = toPlain(report);
      const course = courseMap.get(String(plain.courseId)) || null;
      const summary = summarizeReportSegments(plain.segmentsAnalysis);
      return {
        reportId: plain._id,
        roomId: plain.roomId,
        courseId: plain.courseId,
        courseName: course ? course.name : 'Curso sin nombre',
        courseCode: course ? course.code || '' : '',
        courseModality: course ? course.modality || null : null,
        sessionNumber: plain.sessionNumber,
        generatedAt: plain.generatedAt,
        narrativeSource: plain.narrativeSource || 'template',
        passedVerification:
          typeof plain.passedVerification === 'boolean' ? plain.passedVerification : true,
        teacherModifiedNextPlan: plain.teacherModifiedNextPlan ?? null,
        ...summary,
      };
    });
  }

  async getByRoomId(roomId) {
    const report = await SessionReport.findOne({ roomId });
    if (!report) {
      throw boom.notFound('Session report not found for room');
    }
    return await this.attachCourseInfo(report);
  }

  async updateFeedback(roomId, teacherModifiedNextPlan) {
    const updated = await SessionReport.findOneAndUpdate(
      { roomId },
      { $set: { teacherModifiedNextPlan: Boolean(teacherModifiedNextPlan) } },
      { new: true }
    );
    if (!updated) {
      throw boom.notFound('Session report not found for room');
    }
    return await this.attachCourseInfo(updated);
  }

  async getNextSessionNumber(courseId, roomId = null) {
    if (!courseId) {
      return 1;
    }
    if (roomId) {
      const existing = await SessionReport.findOne({ roomId });
      if (existing && typeof existing.sessionNumber === 'number') {
        return existing.sessionNumber;
      }
    }
    const count = await SessionReport.countDocuments({ courseId });
    return count + 1;
  }

  async invokeAnalyticsService(
    payload,
    { fetchFn = global.fetch, analyticsUrl = config.analyticsUrl, timeoutMs = 15000 } = {}
  ) {
    if (!analyticsUrl || typeof fetchFn !== 'function') {
      return null;
    }

    const baseUrl = String(analyticsUrl).replace(/\/+$/, '');
    const endpoint = `${baseUrl}/api/v1/analyze-session`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response || !response.ok) {
        console.warn(
          `Analytics service returned HTTP ${response ? response.status : 'unknown'} (${endpoint}); using local fallback.`
        );
        return null;
      }

      const data = await response.json();
      if (!data || !Array.isArray(data.segmentsAnalysis)) {
        console.warn(`Analytics service returned invalid payload (${endpoint}); using local fallback.`);
        return null;
      }

      const narrativeSource =
        data.narrativeSource === 'llm' || data.narrativeSource === 'template'
          ? data.narrativeSource
          : 'template';
      if (narrativeSource === 'template' && data.metadata && data.metadata.fallbackReason) {
        console.warn(
          `Analytics Layer 4 narrative used deterministic template: ${data.metadata.fallbackReason}`
        );
      }

      return {
        segmentsAnalysis: data.segmentsAnalysis,
        narrativeText: typeof data.narrativeText === 'string' ? data.narrativeText : '',
        narrativeSource,
        passedVerification:
          typeof data.passedVerification === 'boolean' ? data.passedVerification : true,
      };
    } catch (error) {
      console.warn(
        `Analytics service unavailable (${endpoint}), using local fallback: ${error.message}`
      );
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async finalizeAndSaveReport({
    room,
    sessionPlan = null,
    endedAt = new Date(),
    fetchFn = global.fetch,
    analyticsUrl = config.analyticsUrl,
  }) {
    const roomId = room._id;
    const courseId =
      (sessionPlan && sessionPlan.courseId) || (room && room.courseId) || null;

    const [quickResponses, activities] = await Promise.all([
      SegmentQuickResponse.find({ roomId }),
      RecordActivity.find({ roomId }),
    ]);

    let course = null;
    let courseHistory = null;
    if (courseId) {
      try {
        course = await this.courseService.getById(courseId);
        if (course) {
          courseHistory = await this.courseService.getCourseHistory(courseId);
        }
      } catch (error) {
        console.warn(`Could not load course history for ${courseId}: ${error.message}`);
      }
    }

    const sessionNumber = await this.getNextSessionNumber(courseId, roomId);
    const aggregated = aggregateRoomData({
      room,
      sessionPlan,
      quickResponses,
      activities,
      course,
      courseHistory,
    });

    const analyticsPayload = {
      ...aggregated,
      sessionNumber,
      endedAt,
    };

    const remoteAnalysis = await this.invokeAnalyticsService(analyticsPayload, {
      fetchFn,
      analyticsUrl,
    });

    const analysisResult =
      remoteAnalysis ||
      buildLocalFallbackAnalysis({
        sessionNumber,
        course,
        segmentsRaw: aggregated.segments,
        courseHistory,
      });

    const reportData = {
      roomId,
      courseId,
      sessionNumber,
      generatedAt: endedAt,
      segmentsAnalysis: analysisResult.segmentsAnalysis,
      narrativeText: analysisResult.narrativeText,
      narrativeSource: analysisResult.narrativeSource,
      passedVerification: analysisResult.passedVerification,
    };

    if (!courseId) {
      return {
        saved: false,
        report: {
          ...reportData,
          teacherModifiedNextPlan: null,
        },
      };
    }

    const savedReport = await SessionReport.findOneAndUpdate(
      { roomId },
      {
        $set: reportData,
        $setOnInsert: { teacherModifiedNextPlan: null },
      },
      { upsert: true, new: true, runValidators: true }
    );

    return {
      saved: true,
      report: savedReport,
    };
  }
}

module.exports = SessionReportService;
module.exports.aggregateRoomData = aggregateRoomData;
module.exports.buildLocalFallbackAnalysis = buildLocalFallbackAnalysis;
module.exports.summarizeReportSegments = summarizeReportSegments;
