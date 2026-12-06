const mongoose = require('mongoose');
const boom = require('@hapi/boom');
const SessionPlan = require('../database/entities/session-plan.entity');

function computeDurationMin(startedAt, endedAt) {
  if (!startedAt || !endedAt) {
    return 0;
  }
  const diffMs = Math.max(0, new Date(endedAt).getTime() - new Date(startedAt).getTime());
  return Number((diffMs / 60000).toFixed(2));
}

function toPlainSegment(segment) {
  if (!segment) {
    return null;
  }
  return typeof segment.toObject === 'function' ? segment.toObject() : { ...segment };
}

class SessionPlanService {
  async create({ roomId, courseId, teacherId, segments }) {
    const existing = await SessionPlan.findOne({ roomId });
    if (existing) {
      throw boom.conflict('A session plan already exists for this room');
    }

    const normalizedSegments = [...segments]
      .sort((a, b) => a.order - b.order)
      .map((seg) => ({
        order: seg.order,
        title: seg.title,
        type: seg.type,
        plannedDurationMin: seg.plannedDurationMin,
        objective: seg.objective || '',
        anticipatedDifficulty: Boolean(seg.anticipatedDifficulty),
        status: 'pending',
        startedAt: null,
        endedAt: null,
        actualDurationMin: null,
      }));

    const sessionPlan = new SessionPlan({
      roomId,
      courseId,
      teacherId,
      segments: normalizedSegments,
      currentSegmentIndex: -1,
    });

    return await sessionPlan.save();
  }

  async getByRoomId(roomId) {
    if (!roomId || !mongoose.Types.ObjectId.isValid(roomId)) {
      return null;
    }
    return await SessionPlan.findOne({ roomId });
  }

  async getActiveSegmentIndex(roomId) {
    try {
      if (!roomId || !mongoose.Types.ObjectId.isValid(roomId)) {
        return null;
      }
      const plan = await SessionPlan.findOne({ roomId });
      if (!plan || typeof plan.currentSegmentIndex !== 'number' || plan.currentSegmentIndex < 0) {
        return null;
      }
      return plan.currentSegmentIndex;
    } catch (error) {
      return null;
    }
  }

  async transitionSegment(roomId, { targetIndex, mode = 'next', now = new Date() } = {}) {
    const plan = await SessionPlan.findOne({ roomId });
    if (!plan) {
      throw boom.notFound('Session plan not found for room');
    }

    const segments = Array.isArray(plan.segments) ? plan.segments : [];
    if (segments.length === 0) {
      throw boom.badRequest('Session plan has no segments');
    }

    const currentIndex =
      typeof plan.currentSegmentIndex === 'number' ? plan.currentSegmentIndex : -1;

    let nextIndex;
    if (typeof targetIndex === 'number' && Number.isInteger(targetIndex)) {
      nextIndex = targetIndex;
    } else if (mode === 'start' && currentIndex < 0) {
      nextIndex = 0;
    } else {
      nextIndex = currentIndex + 1;
    }

    if (nextIndex < 0 || nextIndex >= segments.length) {
      throw boom.badRequest(
        `Invalid target segment index ${nextIndex}. Plan has ${segments.length} segments.`
      );
    }

    let previousSegment = null;
    if (
      currentIndex >= 0 &&
      currentIndex < segments.length &&
      segments[currentIndex] &&
      segments[currentIndex].status === 'active'
    ) {
      const currentSeg = segments[currentIndex];
      currentSeg.status = 'completed';
      currentSeg.endedAt = now;
      currentSeg.actualDurationMin = computeDurationMin(currentSeg.startedAt, now);
      previousSegment = toPlainSegment(currentSeg);
    }

    const nextSeg = segments[nextIndex];
    nextSeg.status = 'active';
    nextSeg.startedAt = now;
    nextSeg.endedAt = null;
    nextSeg.actualDurationMin = null;

    plan.currentSegmentIndex = nextIndex;
    const savedPlan = typeof plan.save === 'function' ? await plan.save() : plan;

    return {
      plan: savedPlan,
      previousSegment,
      currentSegment: toPlainSegment(savedPlan.segments[nextIndex]),
    };
  }

  async closeActiveSegment(roomId, now = new Date()) {
    if (!roomId || !mongoose.Types.ObjectId.isValid(roomId)) {
      return null;
    }

    const plan = await SessionPlan.findOne({ roomId });
    if (!plan) {
      return null;
    }

    const segments = Array.isArray(plan.segments) ? plan.segments : [];
    const currentIndex =
      typeof plan.currentSegmentIndex === 'number' ? plan.currentSegmentIndex : -1;

    if (
      currentIndex >= 0 &&
      currentIndex < segments.length &&
      segments[currentIndex] &&
      segments[currentIndex].status === 'active'
    ) {
      const activeSeg = segments[currentIndex];
      activeSeg.status = 'completed';
      activeSeg.endedAt = now;
      activeSeg.actualDurationMin = computeDurationMin(activeSeg.startedAt, now);
      return typeof plan.save === 'function' ? await plan.save() : plan;
    }

    return plan;
  }
}

module.exports = SessionPlanService;
module.exports.computeDurationMin = computeDurationMin;
