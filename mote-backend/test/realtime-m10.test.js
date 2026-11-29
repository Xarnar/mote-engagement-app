const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');

const RoomService = require('../src/services/room.service');
const RecordActivityService = require('../src/services/record-activity.service');
const PollService = require('../src/services/poll.service');
const { InactiveTimeService } = require('../src/services/inactive-time.service');
const { DashboardActivityService } = require('../src/services/dashboard-activity.service');
const jwtHelper = require('../src/helpers/generate-jwt.helper');
const pollRegistry = require('../src/socketio/registries/poll.event.registry');
const Room = require('../src/database/entities/room.entity');

function createMockSocketAndIo() {
  const roomEmissions = [];
  const io = {
    engine: { clientsCount: 2 },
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
  const joinedRooms = [];
  const leftRooms = [];
  let disconnected = false;

  const client = {
    id: 'socket-client-1',
    data: {},
    connected: true,
    on: emitter.on.bind(emitter),
    once: emitter.once.bind(emitter),
    trigger: async (event, data) => {
      const listeners = emitter.listeners(event);
      for (const fn of listeners) {
        await fn(data);
      }
    },
    join(room) {
      joinedRooms.push(room);
    },
    leave(room) {
      leftRooms.push(room);
    },
    emit(event, payload) {
      clientEmissions.push({ event, payload });
    },
    disconnect() {
      disconnected = true;
      this.connected = false;
    },
    get isDisconnected() {
      return disconnected;
    },
  };

  return { io, client, roomEmissions, clientEmissions, joinedRooms, leftRooms };
}

test('M-10: joinRoom uses user._id from JWT when userId arrives empty and replays current poll + flash question', async (t) => {
  const addedUsers = [];
  const initializedTimers = [];

  const originalCheckJWT = jwtHelper.checkJWT;
  t.mock.method(RoomService.prototype, 'exists', async (code) => ({
    _id: 'room-101',
    code,
    currentFlashQuestion: '¿Qué entendieron del tema?',
  }));
  t.mock.method(RoomService.prototype, 'addUser', async (roomId, userId) => {
    addedUsers.push({ roomId, userId });
    return { _id: roomId };
  });
  t.mock.method(InactiveTimeService.prototype, 'initTimer', async (userId, _client, roomId) => {
    initializedTimers.push({ userId, roomId });
    return { userId, roomId, active: true };
  });
  t.mock.method(Room, 'findOne', () => ({
    populate: async () => ({
      currentPoll: {
        toObject: () => ({ _id: 'poll-1', pollTitle: 'Encuesta 1', questions: [] }),
      },
    }),
  }));

  // Reload room.event.controller with mocked checkJWT
  jwtHelper.checkJWT = async () => ({
    _id: 'jwt-student-id-99',
    rol: 'USER_ROLE',
    status: true,
  });
  delete require.cache[require.resolve('../src/socketio/room.event.controller')];
  const { joinRoom } = require('../src/socketio/room.event.controller');

  t.after(() => {
    jwtHelper.checkJWT = originalCheckJWT;
    delete require.cache[require.resolve('../src/socketio/room.event.controller')];
  });

  const { io, client, clientEmissions, joinedRooms } = createMockSocketAndIo();
  joinRoom(io, client);

  await client.trigger('joinRoom', {
    roomCode: 'ABCD',
    token: 'valid-jwt-token',
    userId: '',
  });

  assert.deepEqual(joinedRooms, ['ABCD']);
  assert.deepEqual(addedUsers, [{ roomId: 'room-101', userId: 'jwt-student-id-99' }]);
  assert.deepEqual(initializedTimers, [{ userId: 'jwt-student-id-99', roomId: 'room-101' }]);
  assert.equal(client.data.userId, 'jwt-student-id-99');

  const putPollEvent = clientEmissions.find((e) => e.event === 'putPolls');
  assert.ok(putPollEvent);
  assert.equal(putPollEvent.payload._id, 'poll-1');

  const flashEvent = clientEmissions.find((e) => e.event === 'putFlashQuestionsAdmin');
  assert.ok(flashEvent);
  assert.equal(flashEvent.payload, '¿Qué entendieron del tema?');
});

test('M-10: saveActivityComment emits saved document with _id and markAsDone persists done status', async (t) => {
  const patchedCalls = [];

  t.mock.method(RoomService.prototype, 'getById', async (roomId) => ({
    _id: roomId,
    code: 'XY12',
  }));
  t.mock.method(RecordActivityService.prototype, 'create', async (data) => ({
    toObject: () => ({
      _id: 'saved-comment-id-555',
      ...data,
      date: new Date('2026-11-28T18:00:00.000Z'),
    }),
  }));
  t.mock.method(RecordActivityService.prototype, 'patch', async (id, changes) => {
    patchedCalls.push({ id, changes });
    return { _id: id, ...changes };
  });
  t.mock.method(
    DashboardActivityService.prototype,
    'updateDataDashboardActivity',
    async () => null
  );

  delete require.cache[require.resolve('../src/socketio/record-activity.event.controller')];
  const { saveActivity } = require('../src/socketio/record-activity.event.controller');

  const { io, client, roomEmissions } = createMockSocketAndIo();
  client.data.userId = 'fallback-student-77';
  client.data.rol = 'USER_ROLE';
  saveActivity(io, client);

  const { client: adminClient } = createMockSocketAndIo();
  adminClient.data = { userId: 'admin-teacher-1', rol: 'ADMIN_ROLE' };
  saveActivity(io, adminClient);

  await client.trigger('saveActivityComment', {
    roomId: 'room-xy12',
    activityType: 'comment',
    text: 'Excelente explicación',
    userId: '',
    done: false,
  });

  const commentEmission = roomEmissions.find((e) => e.event === 'activityCommentRealTime');
  assert.ok(commentEmission);
  assert.equal(commentEmission.room, 'XY12_AD');
  assert.equal(commentEmission.payload._id, 'saved-comment-id-555');
  assert.equal(commentEmission.payload.userId, 'fallback-student-77');
  assert.equal(commentEmission.payload.text, 'Excelente explicación');

  await adminClient.trigger('markAsDone', {
    id: commentEmission.payload._id,
    done: true,
  });

  assert.deepEqual(patchedCalls, [
    { id: 'saved-comment-id-555', changes: { done: true } },
  ]);
});

test('M-10: sendPoll, closePoll, and sendFlashQuestion broadcast cleanly to roomCode', async (t) => {
  const currentPollUpdates = [];
  const patchedRooms = [];

  t.mock.method(PollService.prototype, 'getById', async (id) => ({
    _id: id,
    toObject: () => ({ _id: id, pollTitle: `Poll ${id}`, questions: [] }),
  }));
  t.mock.method(Room, 'findOneAndUpdate', async (filter, update) => {
    currentPollUpdates.push({ filter, update });
    return { code: filter.code, currentPoll: update.$set.currentPoll };
  });
  t.mock.method(RoomService.prototype, 'patch', async (roomId, changes) => {
    patchedRooms.push({ roomId, changes });
    return { _id: roomId, ...changes };
  });

  delete require.cache[require.resolve('../src/socketio/poll.event.controller')];
  delete require.cache[require.resolve('../src/socketio/flashquestion.event.controller')];
  const { sendPoll, closePoll } = require('../src/socketio/poll.event.controller');
  const { sendFlashQuestion } = require('../src/socketio/flashquestion.event.controller');

  const { io, client, roomEmissions } = createMockSocketAndIo();
  client.data = { userId: 'admin-teacher-1', rol: 'ADMIN_ROLE' };
  sendPoll(io, client);
  closePoll(io, client);
  sendFlashQuestion(io, client);

  await client.trigger('sendPoll', { roomCode: 'RM01', idPoll: 'poll-A' });
  await client.trigger('closePoll', { roomCode: 'RM01', idPoll: 'poll-A' });
  await client.trigger('sendPoll', { roomCode: 'RM01', idPoll: 'poll-B' });
  await client.trigger('sendFlashQuestion', {
    roomId: 'room-01',
    roomCode: 'RM01',
    question: '  ¿Cuál es la idea principal?  ',
  });

  assert.equal(currentPollUpdates.length, 3);
  assert.equal(currentPollUpdates[0].update.$set.currentPoll, 'poll-A');
  assert.equal(currentPollUpdates[1].update.$set.currentPoll, null);
  assert.equal(currentPollUpdates[2].update.$set.currentPoll, 'poll-B');

  const putPollsEvents = roomEmissions.filter((e) => e.event === 'putPolls');
  assert.equal(putPollsEvents.length, 2);
  assert.equal(putPollsEvents[0].payload._id, 'poll-A');
  assert.equal(putPollsEvents[1].payload._id, 'poll-B');

  const closePollEvents = roomEmissions.filter((e) => e.event === 'closePoll');
  assert.equal(closePollEvents.length, 1);
  assert.equal(closePollEvents[0].room, 'RM01');

  const flashEvents = roomEmissions.filter((e) => e.event === 'putFlashQuestionsAdmin');
  assert.equal(flashEvents.length, 1);
  assert.equal(flashEvents[0].room, 'RM01');
  assert.equal(flashEvents[0].payload, '¿Cuál es la idea principal?');
  assert.deepEqual(patchedRooms, [
    { roomId: 'room-01', changes: { currentFlashQuestion: '¿Cuál es la idea principal?' } },
  ]);
});
