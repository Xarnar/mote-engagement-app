const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');

const {
  mapLikertResponsesByQuestion,
  dicValuesLikert,
  savePollResponses,
} = require('../src/socketio/poll.event.controller');
const PollService = require('../src/services/poll.service');
const { PollResponseService } = require('../src/services/poll-response.service');
const RoomService = require('../src/services/room.service');
const { DashboardPollResponseService } = require('../src/services/dashboard-poll-response.service');
const { DashboardPollResponse } = require('../src/database/entities/dashboard-poll-response.entity');
const { InactiveTimeService, INACTIVITY_LIMIT_SECONDS } = require('../src/services/inactive-time.service');
const InactiveTime = require('../src/database/entities/inactive-time.entity');
const RecordActivityService = require('../src/services/record-activity.service');
const NotificationsService = require('../src/services/notifications.service');
const User = require('../src/database/entities/user.entity');
const typePoll = require('../utils/enums/poll-type.enum');

function createSocketPair() {
  const roomEmissions = [];
  const io = {
    to(room) {
      return {
        emit(event, payload) {
          roomEmissions.push({ room, event, payload });
        },
      };
    },
  };

  const emitter = new EventEmitter();
  const clientEmissions = [];
  const client = {
    id: 'socket-likert-1',
    connected: true,
    on: emitter.on.bind(emitter),
    once: emitter.once.bind(emitter),
    emit(event, payload) {
      clientEmissions.push({ event, payload });
    },
    async trigger(event, data) {
      for (const listener of emitter.listeners(event)) {
        await listener(data);
      }
    },
  };

  return { io, client, roomEmissions, clientEmissions };
}

test('Likert scoring: mapLikertResponsesByQuestion maps inverted scale, explicit/known dimensions, and ignores non-scoreable questions', () => {
  assert.deepEqual(dicValuesLikert, { 1: 5, 2: 4, 3: 3, 4: 2, 5: 1 });

  const pollQuestions = [
    {
      _id: '6595c89f4d53ba532e03b82d', // known behavioral
      type: typePoll.singleOption,
      answers: ['Totalmente de acuerdo', 'De acuerdo', 'Neutral', 'En desacuerdo', 'Totalmente en desacuerdo'],
    },
    {
      _id: '6595c93c4d53ba532e03b82f', // known emotional
      type: typePoll.likert,
    },
    {
      _id: 'q-cog-explicit',
      type: typePoll.likert,
      dimension: 'cognitive',
    },
    {
      _id: 'q-open-text',
      type: 'OPEN_TEXT',
    },
    {
      _id: 'q-cog-second',
      type: typePoll.likert,
      dimension: 'cognitive',
    },
  ];

  const responses = [
    { questionId: '6595c89f4d53ba532e03b82d', option: 1 }, // score 5 -> behavioral
    { questionId: '6595c93c4d53ba532e03b82f', option: [2] }, // score 4 -> emotional
    { questionId: 'q-cog-explicit', option: 4 }, // score 2 -> cognitive
    { questionId: 'q-cog-second', option: 2 }, // score 4 -> cognitive
    { questionId: 'q-open-text', option: 'Texto libre' }, // ignored
    { questionId: 'q-cog-explicit', option: 99 }, // invalid option -> ignored
  ];

  const updates = mapLikertResponsesByQuestion(responses, pollQuestions);

  assert.deepEqual(updates, {
    cognitive: { sum: 6, count: 2 },
    emotional: { sum: 4, count: 1 },
    behavioral: { sum: 5, count: 1 },
  });
});

test('Likert Socket.IO integration: savePollResponses isolates concurrent rooms and broadcasts engagement metrics to each room_AD', async (t) => {
  const savedPollDocs = [];
  const roomMetricsState = new Map();

  t.mock.method(PollResponseService.prototype, 'create', async (doc) => {
    savedPollDocs.push(doc);
    return doc;
  });

  t.mock.method(PollService.prototype, 'getById', async (pollId) => ({
    _id: pollId,
    questions: [
      { _id: 'q1', type: typePoll.likert, dimension: 'cognitive' },
      { _id: 'q2', type: typePoll.likert, dimension: 'emotional' },
      { _id: 'q3', type: typePoll.likert, dimension: 'behavioral' },
    ],
  }));

  t.mock.method(DashboardPollResponseService.prototype, 'updateResponses', async (roomId, updates) => {
    const prev = roomMetricsState.get(roomId) || {
      totalResponses: 0,
      cognitiveSum: 0,
      cognitiveCount: 0,
      emotionalSum: 0,
      emotionalCount: 0,
      behavioralSum: 0,
      behavioralCount: 0,
    };

    const next = {
      roomId,
      totalResponses: prev.totalResponses + 1,
      cognitiveSum: prev.cognitiveSum + updates.cognitive.sum,
      cognitiveCount: prev.cognitiveCount + updates.cognitive.count,
      emotionalSum: prev.emotionalSum + updates.emotional.sum,
      emotionalCount: prev.emotionalCount + updates.emotional.count,
      behavioralSum: prev.behavioralSum + updates.behavioral.sum,
      behavioralCount: prev.behavioralCount + updates.behavioral.count,
    };
    next.cognitive = next.cognitiveCount ? next.cognitiveSum / next.cognitiveCount : 0;
    next.emotional = next.emotionalCount ? next.emotionalSum / next.emotionalCount : 0;
    next.behavioral = next.behavioralCount ? next.behavioralSum / next.behavioralCount : 0;

    roomMetricsState.set(roomId, next);
    return {
      toObject: () => ({ ...next }),
    };
  });

  t.mock.method(RoomService.prototype, 'getById', async (roomId) => {
    if (roomId === 'room-A') return { _id: 'room-A', code: 'RMA1' };
    if (roomId === 'room-B') return { _id: 'room-B', code: 'RMB2' };
    return null;
  });

  const { io, client, roomEmissions, clientEmissions } = createSocketPair();
  savePollResponses(io, client);

  await client.trigger('savePollResponses', {
    roomId: 'room-A',
    pollId: 'poll-1',
    responses: [
      { questionId: 'q1', option: 1 }, // 5
      { questionId: 'q2', option: 2 }, // 4
      { questionId: 'q3', option: 3 }, // 3
    ],
  });

  await client.trigger('savePollResponses', {
    roomId: 'room-B',
    pollId: 'poll-1',
    responses: [
      { questionId: 'q1', option: 5 }, // 1
      { questionId: 'q2', option: 5 }, // 1
      { questionId: 'q3', option: 5 }, // 1
    ],
  });

  assert.equal(savedPollDocs.length, 2);
  assert.equal(clientEmissions.filter((e) => e.event === 'success').length, 2);

  const roomAEmission = roomEmissions.find((e) => e.room === 'RMA1_AD');
  const roomBEmission = roomEmissions.find((e) => e.room === 'RMB2_AD');
  assert.ok(roomAEmission);
  assert.ok(roomBEmission);

  assert.equal(roomAEmission.payload.totalResponses, 1);
  assert.equal(roomAEmission.payload.cognitive, 5);
  assert.equal(roomAEmission.payload.emotional, 4);
  assert.equal(roomAEmission.payload.behavioral, 3);

  assert.equal(roomBEmission.payload.totalResponses, 1);
  assert.equal(roomBEmission.payload.cognitive, 1);
  assert.equal(roomBEmission.payload.emotional, 1);
  assert.equal(roomBEmission.payload.behavioral, 1);
});

test('DashboardPollResponseService.updateResponses builds atomic MongoDB aggregation pipeline per roomId', async (t) => {
  let capturedFilter = null;
  let capturedPipeline = null;
  let capturedOptions = null;

  t.mock.method(DashboardPollResponse, 'findOneAndUpdate', async (filter, pipeline, options) => {
    capturedFilter = filter;
    capturedPipeline = pipeline;
    capturedOptions = options;
    return { roomId: filter.roomId, totalResponses: 1, cognitive: 4.5 };
  });

  const service = new DashboardPollResponseService();
  const result = await service.updateResponses('room-xyz', {
    cognitive: { sum: 9, count: 2 },
    emotional: { sum: 4, count: 1 },
    behavioral: { sum: 0, count: 0 },
  });

  assert.deepEqual(capturedFilter, { roomId: 'room-xyz' });
  assert.equal(Array.isArray(capturedPipeline), true);
  assert.equal(capturedPipeline.length, 2);
  assert.deepEqual(capturedOptions, { new: true, upsert: true });
  assert.equal(result.cognitive, 4.5);
});

test('InactiveTimeService handles inactivity notifications and catches DB errors without uncaught exceptions', async (t) => {
  const service = new InactiveTimeService();
  t.after(() => {
    service.stopAllTimers();
  });

  const notifiedClients = [];
  const createdActivities = [];

  t.mock.method(InactiveTime, 'findOneAndUpdate', async (filter, update) => ({
    userId: filter.userId,
    ...(update.$set || {}),
  }));

  t.mock.method(RecordActivityService.prototype, 'getByUserId', async (userId) => {
    if (userId === 'db-error-user') {
      throw new Error('Simulated transient MongoDB error');
    }
    return {
      userId,
      date: new Date(Date.now() - (INACTIVITY_LIMIT_SECONDS + 30) * 1000),
    };
  });

  t.mock.method(RecordActivityService.prototype, 'create', async (payload) => {
    createdActivities.push(payload);
    return payload;
  });

  t.mock.method(NotificationsService.prototype, 'InactiveTimeNotification', async (client) => {
    notifiedClients.push(client.id);
  });

  const emitterA = new EventEmitter();
  const clientA = { id: 'client-idle', connected: true, once: emitterA.once.bind(emitterA) };
  const clientErr = { id: 'client-err', connected: true, once: emitterA.once.bind(emitterA) };

  await service.initTimer('idle-user-1', clientA, 'room-10');
  await service.initTimer('db-error-user', clientErr, 'room-10');
  assert.equal(service.getActiveWatchersCount(), 2);

  await assert.doesNotReject(() => service.checkActiveWatchers());

  assert.deepEqual(notifiedClients, ['client-idle']);
  assert.equal(createdActivities.length, 1);
  assert.equal(createdActivities[0].userId, 'idle-user-1');

  service.stopAllTimers();
  assert.equal(service.getActiveWatchersCount(), 0);
});

test('User Mongoose schema enforces enum roles and hides password in toJSON()', () => {
  const invalidUser = new User({
    name: 'Invalid Role User',
    email: 'invalid@ucuenca.edu.ec',
    rol: 'admin',
  });
  const validationErr = invalidUser.validateSync();
  assert.ok(validationErr);
  assert.ok(validationErr.errors.rol);

  const validAdmin = new User({
    name: 'Docente Valido',
    email: 'docente@ucuenca.edu.ec',
    password: 'hashed-secret-password',
    rol: 'ADMIN_ROLE',
  });
  assert.equal(validAdmin.validateSync(), undefined);

  const serialized = validAdmin.toJSON();
  assert.equal(serialized.password, undefined);
  assert.equal(serialized.__v, undefined);
  assert.equal(serialized.rol, 'ADMIN_ROLE');
});
