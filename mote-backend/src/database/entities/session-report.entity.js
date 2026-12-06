const mongoose = require('mongoose');

const NARRATIVE_SOURCES = ['llm', 'template'];

const sessionReportSchema = new mongoose.Schema({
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
  sessionNumber: {
    type: Number,
    required: true,
  },
  generatedAt: {
    type: Date,
    default: Date.now,
  },
  segmentsAnalysis: {
    type: [mongoose.Schema.Types.Mixed],
    default: [],
  },
  narrativeText: {
    type: String,
    default: '',
  },
  narrativeSource: {
    type: String,
    enum: NARRATIVE_SOURCES,
    default: 'template',
  },
  passedVerification: {
    type: Boolean,
    default: true,
  },
  teacherModifiedNextPlan: {
    type: Boolean,
    default: null,
  },
});

const SessionReport = mongoose.model('SessionReport', sessionReportSchema);

module.exports = SessionReport;
module.exports.NARRATIVE_SOURCES = NARRATIVE_SOURCES;
