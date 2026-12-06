const mongoose = require('mongoose');

const COURSE_MODALITIES = ['online', 'hybrid'];

const courseSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  code: {
    type: String,
    trim: true,
    default: '',
  },
  teacherId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  modality: {
    type: String,
    enum: COURSE_MODALITIES,
    required: true,
  },
  active: {
    type: Boolean,
    default: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const Course = mongoose.model('Course', courseSchema);

module.exports = Course;
module.exports.COURSE_MODALITIES = COURSE_MODALITIES;
