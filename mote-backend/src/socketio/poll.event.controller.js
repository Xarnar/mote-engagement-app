const PollService = require('../services/poll.service');
const { PollResponseService } = require('../services/poll-response.service');
const RoomService = require('../services/room.service');
const Question = require('../database/entities/question.entity');
const typePoll = require('../../utils/enums/poll-type.enum');
const { setCurrentPoll } = require('./registries/poll.event.registry');
const { DashboardPollResponseService } = require('../services/dashboard-poll-response.service');
const { requireAdminSocket } = require('./socket-auth.helper');

const pollService = new PollService();
const pollResponseService = new PollResponseService();
const roomService = new RoomService();
const dashboardPollResponseService = new DashboardPollResponseService();

const DIMENSIONS = ['cognitive', 'emotional', 'behavioral'];

const KNOWN_QUESTION_DIMENSIONS = {
  '6595c89f4d53ba532e03b82d': 'behavioral',
  '6595c93c4d53ba532e03b82f': 'emotional',
  '6595c9914d53ba532e03b830': 'cognitive',
  '65ce996e09f052e45a26d456': 'cognitive',
  '65ce9a1509f052e45a26d457': 'emotional',
  '65ce9a6509f052e45a26d458': 'behavioral',
};

const dicValuesLikert = {
  1: 5,
  2: 4,
  3: 3,
  4: 2,
  5: 1,
};

const isScoreableQuestion = (question) => {
  if (!question) {
    return false;
  }
  if (question.dimension && DIMENSIONS.includes(question.dimension)) {
    return true;
  }
  if (question.type === typePoll.likert) {
    return true;
  }
  if (question.type === typePoll.singleOption) {
    return Array.isArray(question.answers) && question.answers.length === 5;
  }
  return false;
};

const resolveQuestionDimension = (question, scoreablePollQuestions) => {
  if (!question) {
    return null;
  }
  if (question.dimension && DIMENSIONS.includes(question.dimension)) {
    return question.dimension;
  }

  const questionIdStr = String(question._id);
  if (KNOWN_QUESTION_DIMENSIONS[questionIdStr]) {
    return KNOWN_QUESTION_DIMENSIONS[questionIdStr];
  }

  const idx = scoreablePollQuestions.findIndex(
    (pollQuestion) => String(pollQuestion._id) === questionIdStr
  );
  if (idx >= 0) {
    return DIMENSIONS[idx % DIMENSIONS.length];
  }

  return null;
};

const mapLikertResponsesByQuestion = (responses, pollQuestions = [], extraQuestionsById = new Map()) => {
  const updates = {
    cognitive: { sum: 0, count: 0 },
    emotional: { sum: 0, count: 0 },
    behavioral: { sum: 0, count: 0 },
  };

  const questionsById = new Map();
  const scoreablePollQuestions = [];

  for (const question of pollQuestions) {
    if (!question || !question._id) {
      continue;
    }
    questionsById.set(String(question._id), question);
    if (isScoreableQuestion(question)) {
      scoreablePollQuestions.push(question);
    }
  }

  for (const response of responses) {
    if (!response || !response.questionId) {
      continue;
    }

    const questionIdStr = String(response.questionId);
    const question = questionsById.get(questionIdStr) || extraQuestionsById.get(questionIdStr);
    if (!isScoreableQuestion(question)) {
      continue;
    }

    const rawOption = Array.isArray(response.option) ? response.option[0] : response.option;
    const score = dicValuesLikert[Number(rawOption)];
    if (typeof score !== 'number') {
      continue;
    }

    const dimension = resolveQuestionDimension(question, scoreablePollQuestions);
    if (dimension && updates[dimension]) {
      updates[dimension].sum += score;
      updates[dimension].count += 1;
    }
  }

  return updates;
};

const sendPoll = (io, client) => {
  client.on('sendPoll', async (data) => {
    try {
      const adminAuth = await requireAdminSocket(client, data);
      if (!adminAuth) {
        return;
      }

      const { idPoll, roomCode } = data || {};
      if (!idPoll || !roomCode) {
        client.emit('error', 'Missing idPoll or roomCode.');
        return;
      }

      const poll = await pollService.getById(idPoll);
      if (!poll) {
        client.emit('error', `Poll ${idPoll} not found.`);
        return;
      }

      const currentPoll = poll.toObject();
      await setCurrentPoll(roomCode, poll._id);

      io.to(roomCode).emit('putPolls', currentPoll);
      io.to(roomCode).emit('success', 'Poll send success.');
    } catch (error) {
      console.error('Error sending poll:', error.message);
      client.emit('error', `Error sending poll. Stack: ${error.message}`);
    }
  });
};

const closePoll = (io, client) => {
  client.on('closePoll', async (data) => {
    try {
      const adminAuth = await requireAdminSocket(client, data);
      if (!adminAuth) {
        return;
      }

      const { roomCode } = data || {};
      if (!roomCode) {
        client.emit('error', 'Missing roomCode.');
        return;
      }

      await setCurrentPoll(roomCode, null);
      io.to(roomCode).emit('closePoll', 'Poll closed.');
    } catch (error) {
      console.error('Error closing poll:', error.message);
      client.emit('error', `Error closing poll. Stack: ${error.message}`);
    }
  });
};

const savePollResponses = (io, client) => {
  client.on('savePollResponses', async (data) => {
    try {
      const { roomId, pollId, responses } = data || {};

      if (!roomId || !pollId || !Array.isArray(responses)) {
        client.emit('error', 'Invalid poll response payload.');
        return;
      }

      await pollResponseService.create({
        roomId,
        pollId,
        responses,
      });

      const poll = await pollService.getById(pollId);
      const pollQuestions = poll && Array.isArray(poll.questions) ? poll.questions : [];
      const pollQuestionIds = new Set(pollQuestions.map((q) => String(q._id)));

      const missingIds = responses
        .map((r) => (r && r.questionId ? String(r.questionId) : null))
        .filter((id) => id && !pollQuestionIds.has(id));

      const extraQuestionsById = new Map();
      if (missingIds.length > 0) {
        const extraQuestions = await Question.find({ _id: { $in: missingIds } });
        for (const q of extraQuestions) {
          extraQuestionsById.set(String(q._id), q);
        }
      }

      const updates = mapLikertResponsesByQuestion(responses, pollQuestions, extraQuestionsById);
      const responsePolls = await dashboardPollResponseService.updateResponses(roomId, updates);

      client.emit('success', 'Poll responses saved.');

      const room = await roomService.getById(roomId);
      if (room && responsePolls) {
        io.to(`${room.code}_AD`).emit('dashboardPollsEngagement', responsePolls.toObject());
      }
    } catch (error) {
      console.error('Error saving poll responses:', error.message);
      client.emit('error', `Error saving poll responses. Stack: ${error.message}`);
    }
  });
};

module.exports = {
  sendPoll,
  closePoll,
  savePollResponses,
  mapLikertResponsesByQuestion,
  dicValuesLikert,
};
