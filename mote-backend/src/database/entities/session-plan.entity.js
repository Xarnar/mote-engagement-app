const mongoose = require('mongoose');

const SEGMENT_TYPES = ['exposicion', 'actividad', 'discusion', 'evaluacion'];
const SEGMENT_STATUSES = ['pending', 'active', 'completed'];

const segmentSchema = new mongoose.Schema({
  order: {
    type: Number,
    required: true,
  },
  title: {
    type: String,
    required: true,
    trim: true,
  },
  type: {
    type: String,
    enum: SEGMENT_TYPES,
    required: true,
  },
  plannedDurationMin: {
    type: Number,
    required: true,
  },
  objective: {
    type: String,
    default: '',
    trim: true,
  },
  anticipatedDifficulty: {
    type: Boolean,
    default: false,
  },
  status: {
    type: String,
    enum: SEGMENT_STATUSES,
    default: 'pending',
  },
  startedAt: {
    type: Date,
    default: null,
  },
  endedAt: {
    type: Date,
    default: null,
  },
  actualDurationMin: {
    type: Number,
    default: null,
  },
});

const sessionPlanSchema = new mongoose.Schema({
  roomId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    unique: true,
    required: true,
  },
  courseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: true,
  },
  teacherId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  segments: {
    type: [segmentSchema],
    default: [],
  },
  currentSegmentIndex: {
    type: Number,
    default: -1,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const SessionPlan = mongoose.model('SessionPlan', sessionPlanSchema);

module.exports = SessionPlan;
module.exports.SEGMENT_TYPES = SEGMENT_TYPES;
module.exports.SEGMENT_STATUSES = SEGMENT_STATUSES;
