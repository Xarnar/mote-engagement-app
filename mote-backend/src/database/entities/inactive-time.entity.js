const mongoose = require('mongoose');

const inactiveTimeSchema = new mongoose.Schema({
  userId: {
    type: String,
    required: true,
    unique: [true, 'Uid already used!'],
  },
  roomId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room',
    index: true,
  },
  lastActivity: {
    type: Date,
    required: true,
    default: Date.now,
  },
  inactiveTime: {
    type: Number,
    required: true,
    default: 0,
  },
  active: {
    type: Boolean,
    default: true,
  },
});

const InactiveTime = mongoose.model('InactiveTime', inactiveTimeSchema);

module.exports = InactiveTime;
