const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Buffer } = require('node:buffer');
const { Duplex } = require('node:stream');
const EventEmitter = require('node:events');
const mongoose = require('mongoose');

const config = require('../src/config/config');
if (!config.secretPrivateKey) {
  config.secretPrivateKey = 'test-secret-private-key-mote';
}

const createApp = require('../src/app');
const { generateJWT } = require('../src/helpers/generate-jwt.helper');
const UserService = require('../src/services/user.service');
const RoomService = require('../src/services/room.service');
const PollService = require('../src/services/poll.service');
const RecordActivityService = require('../src/services/record-activity.service');
const { PollResponseService } = require('../src/services/poll-response.service');
const { DashboardEmotionsService } = require('../src/services/dashboard-emotions.service');
const { DashboardActivityService } = require('../src/services/dashboard-activity.service');
const { DashboardPollResponseService } = require('../src/services/dashboard-poll-response.service');
const { InactiveTimeService } = require('../src/services/inactive-time.service');
const Room = require('../src/database/entities/room.entity');

function createTestClient(app) {
  return async function request(path, { method = 'GET', headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
      const socket = new Duplex({
        read() {},
        write(_chunk, _encoding, callback) {
          callback();
        },
      });
      socket.remoteAddress = '127.0.0.1';

      const req = new http.IncomingMessage(socket);
      req.method = method;
      req.url = `/api/v1${path}`;

      const normalizedHeaders = {};
      for (const [k, v] of Object.entries(headers)) {
        normalizedHeaders[k.toLowerCase()] = String(v);
      }

      let rawBody = null;
      if (body !== undefined) {
        rawBody = Buffer.from(JSON.stringify(body), 'utf8');
        normalizedHeaders['content-type'] = 'application/json';
        normalizedHeaders['content-length'] = String(rawBody.length);
      }
      req.headers = normalizedHeaders;

      const res = new http.ServerResponse(req);
      res.assignSocket(socket);

      const chunks = [];
      const origWrite = res.write.bind(res);
      const origEnd = res.end.bind(res);

      res.write = (chunk, encoding, cb) => {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
        }
        return origWrite(chunk, encoding, cb);
      };

      res.end = (chunk, encoding, cb) => {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
        }
        origEnd(chunk, encoding, cb);

        const rawResponse = Buffer.concat(chunks).toString('utf8');
        let parsed = null;
        try {
          parsed = rawResponse ? JSON.parse(rawResponse) : null;
        } catch (_err) {
          parsed = rawResponse;
        }
        resolve({ status: res.statusCode, body: parsed });
      };

      res.on('error', reject);
      app(req, res);

      if (rawBody) {
        req.push(rawBody);
      }
      req.push(null);
    });
  };
}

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

  function makeClient(id = 'socket-1') {
    const emitter = new EventEmitter();
    const clientEmissions = [];
    const joinedRooms = [];
    const leftRooms = [];
    return {
      id,
      data: {},
      connected: true,
      on: emitter.on.bind(emitter),
      once: emitter.once.bind(emitter),
      async trigger(event, data) {
        for (const fn of emitter.listeners(event)) {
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
        this.connected = false;
      },
      clientEmissions,
      joinedRooms,
      leftRooms,
    };
  }

  return { io, roomEmissions, makeClient };
}

test('M-11 REST: /dashboard-* and /poll-responses require verifyJWT and /dashboard-activities/clearIntervals enforces ADMIN_ROLE', async (t) => {
  const app = createApp();
  const request = createTestClient(app);

  const adminId = new mongoose.Types.ObjectId().toString();
  const studentId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  const pollId = new mongoose.Types.ObjectId().toString();

  t.mock.method(UserService.prototype, 'getById', async (id) => {
    if (String(id) === adminId) {
      return { _id: adminId, rol: 'ADMIN_ROLE', status: true };
    }
    return null;
  });

  let clearedRoomId = null;
  t.mock.method(DashboardActivityService.prototype, 'getAll', async () => [{ roomId }]);
  t.mock.method(DashboardActivityService.prototype, 'getById', async (id) => [{ roomId: id }]);
  t.mock.method(DashboardActivityService.prototype, 'clearIntervalByRoomId', (id) => {
    clearedRoomId = id;
  });
  t.mock.method(DashboardEmotionsService.prototype, 'getAll', async () => [{ roomId }]);
  t.mock.method(DashboardEmotionsService.prototype, 'getById', async (id) => ({ roomId: id }));
  t.mock.method(DashboardPollResponseService.prototype, 'getById', async (id) => ({ roomId: id }));
  t.mock.method(PollResponseService.prototype, 'getAll', async () => [{ pollId }]);
  t.mock.method(PollResponseService.prototype, 'getResponsesForPoll', async (id) => [{ pollId: id }]);
  t.mock.method(RoomService.prototype, 'patch', async (id, body) => ({ _id: id, ...body }));

  // Unauthenticated requests -> 401
  const protectedPaths = [
    `/dashboard-activities`,
    `/dashboard-activities/${roomId}`,
    `/dashboard-activities/clearIntervals?roomId=${roomId}`,
    `/dashboard-emotions`,
    `/dashboard-emotions/${roomId}`,
    `/dashboard-poll-responses/${roomId}`,
    `/poll-responses`,
    `/poll-responses/poll/${pollId}`,
  ];

  for (const path of protectedPaths) {
    const res = await request(path);
    assert.equal(res.status, 401, `Expected 401 on unauthenticated GET ${path}`);
  }

  const unauthPostPollResp = await request('/poll-responses', {
    method: 'POST',
    body: { roomId, pollId, responses: [] },
  });
  assert.equal(unauthPostPollResp.status, 401);

  const guestToken = await generateJWT(studentId, 'USER_ROLE', {
    guest: true,
    roomId,
  });
  const adminToken = await generateJWT(adminId, 'ADMIN_ROLE');

  // Student guest JWT can read protected resources if needed, EXCEPT clearIntervals -> 403
  const studentClear = await request(`/dashboard-activities/clearIntervals?roomId=${roomId}`, {
    headers: { Authorization: `Bearer ${guestToken}` },
  });
  assert.equal(studentClear.status, 403);
  assert.equal(clearedRoomId, null);

  // Admin JWT succeeds on clearIntervals and dashboard/poll-responses routes
  const adminClear = await request(`/dashboard-activities/clearIntervals?roomId=${roomId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminClear.status, 200);
  assert.equal(clearedRoomId, roomId);

  const adminEmotions = await request(`/dashboard-emotions/${roomId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminEmotions.status, 200);

  const adminDashPoll = await request(`/dashboard-poll-responses/${roomId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminDashPoll.status, 200);

  const adminPollResps = await request(`/poll-responses/poll/${pollId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminPollResps.status, 200);

  // PATCH /room/:id enforces updateRoomDto ({ name }, rejecting { newName })
  const invalidPatch = await request(`/room/${roomId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { newName: 'Sala Renombrada' },
  });
  assert.equal(invalidPatch.status, 400);

  const validPatch = await request(`/room/${roomId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { name: 'Sala Renombrada' },
  });
  assert.equal(validPatch.status, 200);
  assert.equal(validPatch.body.name, 'Sala Renombrada');
});

test('M-11 Socket.IO: rejects non-admin sockets on teacher events and enforces JWT userId on saveActivity*', async (t) => {
  const createdActivities = [];
  const updatedDashboards = [];
  const patchedActivities = [];
  const patchedRooms = [];
  let setPollCalled = false;

  t.mock.method(RoomService.prototype, 'getById', async (roomId) => ({
    _id: roomId,
    code: 'SEC1',
  }));
  t.mock.method(RoomService.prototype, 'patch', async (roomId, changes) => {
    patchedRooms.push({ roomId, changes });
    return { _id: roomId, code: 'SEC1', ...changes };
  });
  t.mock.method(PollService.prototype, 'getById', async (id) => ({
    _id: id,
    toObject: () => ({ _id: id, pollTitle: 'Poll', questions: [] }),
  }));
  t.mock.method(Room, 'findOneAndUpdate', async () => {
    setPollCalled = true;
    return {};
  });
  t.mock.method(RecordActivityService.prototype, 'create', async (payload) => {
    createdActivities.push(payload);
    return { _id: `act-${createdActivities.length}`, ...payload };
  });
  t.mock.method(RecordActivityService.prototype, 'patch', async (id, changes) => {
    patchedActivities.push({ id, changes });
    return { _id: id, ...changes };
  });
  t.mock.method(
    DashboardActivityService.prototype,
    'updateDataDashboardActivity',
    async (roomId, userId, activityType) => {
      updatedDashboards.push({ roomId, userId, activityType });
      return null;
    }
  );
  t.mock.method(DashboardEmotionsService.prototype, 'updateEmotion', async () => null);

  delete require.cache[require.resolve('../src/socketio/poll.event.controller')];
  delete require.cache[require.resolve('../src/socketio/flashquestion.event.controller')];
  delete require.cache[require.resolve('../src/socketio/record-activity.event.controller')];

  const { sendPoll, closePoll } = require('../src/socketio/poll.event.controller');
  const { sendFlashQuestion, closeFlashQuestion } = require('../src/socketio/flashquestion.event.controller');
  const { saveActivity } = require('../src/socketio/record-activity.event.controller');

  const { io, roomEmissions, makeClient } = createMockSocketAndIo();

  // 1. Student socket attempting teacher-only events -> rejected
  const studentSocket = makeClient('student-socket');
  studentSocket.data = { userId: 'real-jwt-student-42', rol: 'USER_ROLE', roomCode: 'SEC1' };
  sendPoll(io, studentSocket);
  closePoll(io, studentSocket);
  sendFlashQuestion(io, studentSocket);
  closeFlashQuestion(io, studentSocket);
  saveActivity(io, studentSocket);

  await studentSocket.trigger('sendPoll', { roomCode: 'SEC1', idPoll: 'poll-1' });
  await studentSocket.trigger('closePoll', { roomCode: 'SEC1' });
  await studentSocket.trigger('sendFlashQuestion', {
    roomId: 'room-sec1',
    roomCode: 'SEC1',
    question: 'Intento de estudiante',
  });
  await studentSocket.trigger('closeFlashQuestion', { roomId: 'room-sec1', roomCode: 'SEC1' });
  await studentSocket.trigger('markAsDone', { id: 'act-1', done: true });

  assert.equal(setPollCalled, false);
  assert.equal(patchedRooms.length, 0);
  assert.equal(patchedActivities.length, 0);
  assert.equal(roomEmissions.length, 0);
  assert.equal(
    studentSocket.clientEmissions.filter((e) => e.event === 'error').length,
    5
  );

  // 2. Spoofed userId in saveActivity, saveActivityComment, saveActivityFlashAnswer -> ignored in favor of JWT userId
  await studentSocket.trigger('saveActivity', {
    roomId: 'room-sec1',
    activityType: 'click',
    userId: 'spoofed-victim-id',
  });
  await studentSocket.trigger('saveActivityComment', {
    roomId: 'room-sec1',
    activityType: 'comment',
    text: 'Pregunta legítima',
    userId: 'spoofed-victim-id',
    done: false,
  });
  await studentSocket.trigger('saveActivityFlashAnswer', {
    roomId: 'room-sec1',
    activityType: 'flashquestion',
    text: 'Respuesta legítima',
    userId: 'spoofed-victim-id',
    done: false,
  });

  assert.equal(createdActivities.length, 3);
  for (const act of createdActivities) {
    assert.equal(act.userId, 'real-jwt-student-42');
  }
  for (const metric of updatedDashboards) {
    assert.equal(metric.userId, 'real-jwt-student-42');
  }

  // 3. Unauthenticated socket attempting saveActivity with forged userId -> rejected
  const anonSocket = makeClient('anon-socket');
  saveActivity(io, anonSocket);
  sendFlashQuestion(io, anonSocket);

  await anonSocket.trigger('saveActivity', {
    roomId: 'room-sec1',
    activityType: 'click',
    userId: 'forged-user-id',
  });
  await anonSocket.trigger('saveActivityFlashAnswer', {
    roomId: 'room-sec1',
    activityType: 'flashquestion',
    text: 'Forged answer',
    userId: 'forged-user-id',
  });

  assert.equal(createdActivities.length, 3);
  assert.equal(anonSocket.clientEmissions.filter((e) => e.event === 'error').length, 2);
});

test('M-11 FlashQuestion lifecycle: closeFlashQuestion clears currentFlashQuestion so late students do not receive stale questions', async (t) => {
  const roomState = {
    _id: 'room-fq-1',
    code: 'FQ01',
    currentFlashQuestion: '',
    currentPoll: null,
  };

  t.mock.method(UserService.prototype, 'getById', async (id) => {
    if (String(id) === 'teacher-id-1') {
      return { _id: 'teacher-id-1', rol: 'ADMIN_ROLE', status: true };
    }
    return null;
  });
  t.mock.method(RoomService.prototype, 'exists', async (code) => {
    if (code === 'FQ01') {
      return { ...roomState };
    }
    return null;
  });
  t.mock.method(RoomService.prototype, 'patch', async (_id, changes) => {
    Object.assign(roomState, changes);
    return { ...roomState };
  });
  t.mock.method(RoomService.prototype, 'addUser', async () => roomState);
  t.mock.method(InactiveTimeService.prototype, 'initTimer', async () => ({}));
  t.mock.method(Room, 'findOne', () => ({
    populate: async () => ({ currentPoll: null }),
  }));

  delete require.cache[require.resolve('../src/socketio/room.event.controller')];
  delete require.cache[require.resolve('../src/socketio/flashquestion.event.controller')];
  const { joinRoom } = require('../src/socketio/room.event.controller');
  const { sendFlashQuestion, closeFlashQuestion } = require('../src/socketio/flashquestion.event.controller');

  const { io, roomEmissions, makeClient } = createMockSocketAndIo();

  const adminToken = await generateJWT('teacher-id-1', 'ADMIN_ROLE');
  const student1Token = await generateJWT(new mongoose.Types.ObjectId().toString(), 'USER_ROLE', {
    guest: true,
    roomId: roomState._id,
  });
  const student2Token = await generateJWT(new mongoose.Types.ObjectId().toString(), 'USER_ROLE', {
    guest: true,
    roomId: roomState._id,
  });

  const teacherSocket = makeClient('teacher');
  joinRoom(io, teacherSocket);
  sendFlashQuestion(io, teacherSocket);
  closeFlashQuestion(io, teacherSocket);

  await teacherSocket.trigger('joinRoom', { roomCode: 'FQ01', token: adminToken });
  await teacherSocket.trigger('sendFlashQuestion', {
    roomId: roomState._id,
    roomCode: 'FQ01',
    question: '¿Qué es un WebSocket?',
  });

  assert.equal(roomState.currentFlashQuestion, '¿Qué es un WebSocket?');

  // Student 1 joins while question is active -> receives putFlashQuestionsAdmin
  const student1Socket = makeClient('student-1');
  joinRoom(io, student1Socket);
  await student1Socket.trigger('joinRoom', { roomCode: 'FQ01', token: student1Token });
  assert.ok(
    student1Socket.clientEmissions.some(
      (e) => e.event === 'putFlashQuestionsAdmin' && e.payload === '¿Qué es un WebSocket?'
    )
  );

  // Teacher closes flash question -> clears DB state and notifies room
  await teacherSocket.trigger('closeFlashQuestion', {
    roomId: roomState._id,
    roomCode: 'FQ01',
  });

  assert.equal(roomState.currentFlashQuestion, '');
  assert.ok(
    roomEmissions.some((e) => e.room === 'FQ01' && e.event === 'closeFlashQuestion')
  );

  // Student 2 joins after question is closed -> does NOT receive stale question
  const student2Socket = makeClient('student-2');
  joinRoom(io, student2Socket);
  await student2Socket.trigger('joinRoom', { roomCode: 'FQ01', token: student2Token });
  assert.equal(
    student2Socket.clientEmissions.some((e) => e.event === 'putFlashQuestionsAdmin'),
    false
  );
});
