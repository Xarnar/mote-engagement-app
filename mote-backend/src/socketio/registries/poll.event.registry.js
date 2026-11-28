const Room = require('../../database/entities/room.entity');

const getCurrentPoll = async (roomCode) => {
  if (!roomCode) {
    return null;
  }
  const room = await Room.findOne({ code: roomCode }).populate({
    path: 'currentPoll',
    populate: { path: 'questions' },
  });
  return room && room.currentPoll ? room.currentPoll.toObject() : null;
};

const setCurrentPoll = async (roomCode, pollId) => {
  if (!roomCode) {
    return null;
  }
  return await Room.findOneAndUpdate(
    { code: roomCode },
    { $set: { currentPoll: pollId || null } },
    { new: true }
  );
};

module.exports = { getCurrentPoll, setCurrentPoll };
