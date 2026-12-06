const mongoose = require('mongoose');

const STUDENT_MODALITIES = ['aula', 'distancia', 'no_especificado'];
const BINARY_RESPONSE_VALUES = [0, 1];

const segmentQuickResponseSchema = new mongoose.Schema({
  roomId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    required: true,
  },
  segmentIndex: {
    type: Number,
    required: true,
  },
  userId: {
    type: String,
    required: true,
  },
  modality: {
    type: String,
    enum: STUDENT_MODALITIES,
    default: 'no_especificado',
  },
  comprehension: {
    type: Number,
    enum: BINARY_RESPONSE_VALUES,
    required: true,
  },
  affective: {
    type: Number,
    enum: BINARY_RESPONSE_VALUES,
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

segmentQuickResponseSchema.index(
  { roomId: 1, segmentIndex: 1, userId: 1 },
  { unique: true }
);

const SegmentQuickResponse = mongoose.model(
  'SegmentQuickResponse',
  segmentQuickResponseSchema
);

module.exports = SegmentQuickResponse;
module.exports.STUDENT_MODALITIES = STUDENT_MODALITIES;
module.exports.BINARY_RESPONSE_VALUES = BINARY_RESPONSE_VALUES;
