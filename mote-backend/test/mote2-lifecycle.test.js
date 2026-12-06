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
const Course = require('../src/database/entities/course.entity');
const SessionPlan = require('../src/database/entities/session-plan.entity');
const SegmentQuickResponse = require('../src/database/entities/segment-quick-response.entity');
const SessionReport = require('../src/database/entities/session-report.entity');
const Room = require('../src/database/entities/room.entity');
const { RecordActivity } = require('../src/database/entities/record-activity.entity');

const UserService = require('../src/services/user.service');
const CourseService = require('../src/services/course.service');
const RoomService = require('../src/services/room.service');
const SessionPlanService = require('../src/services/session-plan.service');
const SessionReportService = require('../src/services/session-report.service');
const RecordActivityService = require('../src/services/record-activity.service');
const { DashboardEmotionsService } = require('../src/services/dashboard-emotions.service');
const { DashboardActivityService } = require('../src/services/dashboard-activity.service');
const { DashboardPollResponseService } = require('../src/services/dashboard-poll-response.service');
const { InactiveTimeService } = require('../src/services/inactive-time.service');
const InactiveTime = require('../src/database/entities/inactive-time.entity');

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
    engine: { clientsCount: 4 },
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
      emit(event, payload) {
        clientEmissions.push({ event, payload });
      },
      disconnect() {
        this.connected = false;
      },
      clientEmissions,
    };
  }

  return { io, roomEmissions, makeClient };
}

test('MoTE-2 Schemas: validate Course, SessionPlan, SegmentQuickResponse unique index, SessionReport, Room.courseId, and RecordActivity tagging fields', () => {
  const teacherId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  const roomId = new mongoose.Types.ObjectId();

  const course = new Course({
    name: 'Sistemas Distribuidos',
    code: 'SIS-401',
    teacherId,
    modality: 'hybrid',
  });
  assert.equal(course.validateSync(), undefined);
  assert.equal(course.active, true);

  const invalidCourse = new Course({
    name: 'Invalid',
    teacherId,
    modality: 'presencial',
  });
  assert.ok(invalidCourse.validateSync().errors.modality);

  const plan = new SessionPlan({
    roomId,
    courseId,
    teacherId,
    segments: [
      {
        order: 0,
        title: 'Introducción a Raft',
        type: 'exposicion',
        plannedDurationMin: 15,
        objective: 'Comprender liderazgo y logs',
        anticipatedDifficulty: true,
      },
    ],
  });
  assert.equal(plan.validateSync(), undefined);
  assert.equal(plan.currentSegmentIndex, -1);
  assert.equal(plan.segments[0].status, 'pending');
  assert.equal(plan.segments[0].startedAt, null);

  const qr = new SegmentQuickResponse({
    roomId,
    segmentIndex: 0,
    userId: 'student-1',
    modality: 'distancia',
    comprehension: 1,
    affective: 0,
  });
  assert.equal(qr.validateSync(), undefined);

  const indexes = SegmentQuickResponse.schema.indexes();
  const hasCompoundUnique = indexes.some(
    ([fields, options]) =>
      fields.roomId === 1 &&
      fields.segmentIndex === 1 &&
      fields.userId === 1 &&
      options.unique === true
  );
  assert.equal(hasCompoundUnique, true);

  const report = new SessionReport({
    roomId,
    courseId,
    sessionNumber: 1,
    segmentsAnalysis: [{ segmentIndex: 0 }],
  });
  assert.equal(report.validateSync(), undefined);
  assert.equal(report.narrativeSource, 'template');
  assert.equal(report.passedVerification, true);
  assert.equal(report.teacherModifiedNextPlan, null);

  const room = new Room({
    name: 'Sesión 1',
    code: 'MT21',
    courseId,
  });
  assert.equal(room.validateSync(), undefined);
  assert.equal(String(room.courseId), String(courseId));

  const activity = new RecordActivity({
    activityType: 'i dont get it',
    roomId,
    userId: 'student-1',
    segmentIndex: 2,
    modality: 'aula',
  });
  assert.equal(activity.validateSync(), undefined);
  assert.equal(activity.segmentIndex, 2);
  assert.equal(activity.modality, 'aula');
});

test('MoTE-2 Segment Transition: startSegment and nextSegment update statuses, actualDurationMin, and emit segmentChanged to room and room_AD', async (t) => {
  const roomId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  const teacherId = new mongoose.Types.ObjectId();

  const planDoc = {
    _id: new mongoose.Types.ObjectId(),
    roomId,
    courseId,
    teacherId,
    currentSegmentIndex: -1,
    segments: [
      {
        order: 0,
        title: 'Conceptos base',
        type: 'exposicion',
        plannedDurationMin: 10,
        objective: 'Definiciones',
        anticipatedDifficulty: false,
        status: 'pending',
        startedAt: null,
        endedAt: null,
        actualDurationMin: null,
      },
      {
        order: 1,
        title: 'Taller práctico',
        type: 'actividad',
        plannedDurationMin: 20,
        objective: 'Aplicar',
        anticipatedDifficulty: true,
        status: 'pending',
        startedAt: null,
        endedAt: null,
        actualDurationMin: null,
      },
    ],
    saveCalls: 0,
    async save() {
      this.saveCalls += 1;
      return this;
    },
  };

  t.mock.method(SessionPlan, 'findOne', async (query) => {
    if (String(query.roomId) === String(roomId)) {
      return planDoc;
    }
    return null;
  });

  const service = new SessionPlanService();
  const t0 = new Date('2026-12-06T15:00:00.000Z');
  const t1 = new Date('2026-12-06T15:12:30.000Z'); // 12.5 min later

  const started = await service.transitionSegment(roomId, { mode: 'start', now: t0 });
  assert.equal(started.plan.currentSegmentIndex, 0);
  assert.equal(started.previousSegment, null);
  assert.equal(started.currentSegment.status, 'active');
  assert.deepEqual(started.currentSegment.startedAt, t0);

  const advanced = await service.transitionSegment(roomId, { mode: 'next', now: t1 });
  assert.equal(advanced.plan.currentSegmentIndex, 1);
  assert.equal(advanced.previousSegment.status, 'completed');
  assert.deepEqual(advanced.previousSegment.endedAt, t1);
  assert.equal(advanced.previousSegment.actualDurationMin, 12.5);
  assert.equal(advanced.currentSegment.status, 'active');
  assert.deepEqual(advanced.currentSegment.startedAt, t1);
  assert.equal(planDoc.saveCalls, 2);

  // Socket.IO broadcast & RBAC verification
  planDoc.currentSegmentIndex = -1;
  planDoc.segments[0].status = 'pending';
  planDoc.segments[0].startedAt = null;
  planDoc.segments[0].endedAt = null;
  planDoc.segments[0].actualDurationMin = null;
  planDoc.segments[1].status = 'pending';
  planDoc.segments[1].startedAt = null;

  t.mock.method(RoomService.prototype, 'getById', async () => ({
    _id: roomId,
    code: 'SEG1',
    users: ['u1', 'u2'],
  }));

  delete require.cache[require.resolve('../src/socketio/session-lifecycle.event.controller')];
  const { registerSessionLifecycleEvents } = require('../src/socketio/session-lifecycle.event.controller');

  const { io, roomEmissions, makeClient } = createMockSocketAndIo();
  const adminClient = makeClient('admin-1');
  adminClient.data = { userId: String(teacherId), rol: 'ADMIN_ROLE', roomCode: 'SEG1' };
  const studentClient = makeClient('student-1');
  studentClient.data = { userId: 'u1', rol: 'USER_ROLE', roomCode: 'SEG1' };

  registerSessionLifecycleEvents(io, adminClient);
  registerSessionLifecycleEvents(io, studentClient);

  // Student rejected
  await studentClient.trigger('startSegment', { roomId: String(roomId) });
  assert.equal(studentClient.clientEmissions.filter((e) => e.event === 'error').length, 1);
  assert.equal(roomEmissions.length, 0);

  // Admin starts segment 0 and advances to segment 1
  await adminClient.trigger('startSegment', { roomId: String(roomId) });
  await adminClient.trigger('nextSegment', { roomId: String(roomId) });

  const segChanges = roomEmissions.filter((e) => e.event === 'segmentChanged');
  assert.equal(segChanges.length, 4); // 2 transitions x (SEG1 + SEG1_AD)
  assert.deepEqual(
    segChanges.map((e) => [e.room, e.payload.currentSegmentIndex]),
    [
      ['SEG1', 0],
      ['SEG1_AD', 0],
      ['SEG1', 1],
      ['SEG1_AD', 1],
    ]
  );
  assert.equal(segChanges[3].payload.previousSegment.status, 'completed');
  assert.equal(segChanges[3].payload.currentSegment.title, 'Taller práctico');
});

test('MoTE-2 QuickPoll Upsert: triggerQuickPoll emits openQuickPoll and submitQuickPoll upserts SegmentQuickResponse and notifies admin', async (t) => {
  const roomId = new mongoose.Types.ObjectId();
  const store = new Map();
  const upsertCalls = [];

  t.mock.method(SegmentQuickResponse, 'findOneAndUpdate', async (filter, update, options) => {
    upsertCalls.push({ filter, update, options });
    const key = `${filter.roomId}:${filter.segmentIndex}:${filter.userId}`;
    const doc = {
      _id: store.has(key) ? store.get(key)._id : new mongoose.Types.ObjectId(),
      roomId: filter.roomId,
      segmentIndex: filter.segmentIndex,
      userId: filter.userId,
      ...update.$set,
    };
    store.set(key, doc);
    return doc;
  });

  t.mock.method(SegmentQuickResponse, 'find', async (filter) => {
    return Array.from(store.values()).filter(
      (doc) =>
        String(doc.roomId) === String(filter.roomId) &&
        doc.segmentIndex === filter.segmentIndex
    );
  });

  t.mock.method(RoomService.prototype, 'getById', async () => ({
    _id: roomId,
    code: 'QP01',
    users: ['stu-1', 'stu-2', 'stu-3'],
  }));

  t.mock.method(SessionPlanService.prototype, 'getByRoomId', async () => ({
    roomId,
    currentSegmentIndex: 1,
    segments: [
      { order: 0, title: 'Intro' },
      { order: 1, title: 'Consenso Distribuido' },
    ],
  }));

  delete require.cache[require.resolve('../src/socketio/session-lifecycle.event.controller')];
  const { registerSessionLifecycleEvents } = require('../src/socketio/session-lifecycle.event.controller');

  const { io, roomEmissions, makeClient } = createMockSocketAndIo();
  const adminClient = makeClient('admin-qp');
  adminClient.data = { userId: 'teacher-1', rol: 'ADMIN_ROLE', roomCode: 'QP01' };

  const student1 = makeClient('stu-1-sock');
  student1.data = { userId: 'stu-1', rol: 'USER_ROLE', roomCode: 'QP01', modality: 'aula' };

  const student2 = makeClient('stu-2-sock');
  student2.data = { userId: 'stu-2', rol: 'USER_ROLE', roomCode: 'QP01' };

  registerSessionLifecycleEvents(io, adminClient);
  registerSessionLifecycleEvents(io, student1);
  registerSessionLifecycleEvents(io, student2);

  await adminClient.trigger('triggerQuickPoll', { roomId: String(roomId) });
  const openEvent = roomEmissions.find((e) => e.event === 'openQuickPoll');
  assert.ok(openEvent);
  assert.equal(openEvent.room, 'QP01');
  assert.equal(openEvent.payload.segmentIndex, 1);
  assert.equal(openEvent.payload.segmentTitle, 'Consenso Distribuido');

  // Student 1 submits first answer (with spoofed userId ignored)
  await student1.trigger('submitQuickPoll', {
    roomId: String(roomId),
    segmentIndex: 1,
    userId: 'spoofed-other-student',
    modality: 'aula',
    comprehension: 1,
    affective: 1,
  });

  // Student 1 updates their own response (upsert -> still 1 unique response)
  await student1.trigger('submitQuickPoll', {
    roomId: String(roomId),
    segmentIndex: 1,
    modality: 'aula',
    comprehension: 0,
    affective: 0,
  });

  // Student 2 submits from distancia
  await student2.trigger('submitQuickPoll', {
    roomId: String(roomId),
    segmentIndex: 1,
    modality: 'distancia',
    comprehension: 1,
    affective: 1,
  });

  assert.equal(upsertCalls.length, 3);
  assert.equal(upsertCalls[0].filter.userId, 'stu-1');
  assert.equal(upsertCalls[0].options.upsert, true);
  assert.equal(store.size, 2);

  const progressEvents = roomEmissions.filter((e) => e.event === 'quickPollProgress');
  assert.equal(progressEvents.length, 3);
  const latestProgress = progressEvents[2];
  assert.equal(latestProgress.room, 'QP01_AD');
  assert.equal(latestProgress.payload.respondedCount, 2);
  assert.equal(latestProgress.payload.connectedCount, 3);
  assert.equal(latestProgress.payload.incomprehensionCount, 1);
  assert.equal(latestProgress.payload.negativeAffectCount, 1);
  assert.deepEqual(latestProgress.payload.byModality, {
    aula: 1,
    distancia: 1,
    no_especificado: 0,
  });
});

test('MoTE-2 Activity Tagging: saveActivity and saveActivityComment automatically tag active segmentIndex and modality', async (t) => {
  const roomId = new mongoose.Types.ObjectId();
  const createdActivities = [];

  t.mock.method(SessionPlanService.prototype, 'getActiveSegmentIndex', async (id) => {
    assert.equal(String(id), String(roomId));
    return 2;
  });
  t.mock.method(RecordActivityService.prototype, 'create', async (payload) => {
    createdActivities.push(payload);
    return { _id: `act-${createdActivities.length}`, ...payload };
  });
  t.mock.method(RoomService.prototype, 'getById', async () => ({
    _id: roomId,
    code: 'TAG1',
  }));
  t.mock.method(
    DashboardActivityService.prototype,
    'updateDataDashboardActivity',
    async () => null
  );
  t.mock.method(DashboardEmotionsService.prototype, 'updateEmotion', async () => null);

  delete require.cache[require.resolve('../src/socketio/record-activity.event.controller')];
  const { saveActivity } = require('../src/socketio/record-activity.event.controller');

  const { io, makeClient } = createMockSocketAndIo();
  const studentClient = makeClient('stu-tag');
  studentClient.data = { userId: 'stu-tag-1', rol: 'USER_ROLE', roomCode: 'TAG1' };
  saveActivity(io, studentClient);

  await studentClient.trigger('saveActivity', {
    roomId: String(roomId),
    activityType: 'i dont get it',
    modality: 'distancia',
  });

  await studentClient.trigger('saveActivityComment', {
    roomId: String(roomId),
    activityType: 'emotion',
    text: 'sad',
    modality: 'aula',
    done: false,
  });

  assert.equal(createdActivities.length, 2);
  assert.equal(createdActivities[0].segmentIndex, 2);
  assert.equal(createdActivities[0].modality, 'distancia');
  assert.equal(createdActivities[1].segmentIndex, 2);
  assert.equal(createdActivities[1].modality, 'aula');
});

test('MoTE-2 Formal Closure (endSession): closes active segment, marks Room closed, clears room intervals, aggregates aula vs distancia, falls back cleanly when analytics is offline, saves SessionReport, and emits sessionEnded', async (t) => {
  const roomId = new mongoose.Types.ObjectId();
  const otherRoomId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  const teacherId = new mongoose.Types.ObjectId();

  const startedAt = new Date(Date.now() - 15 * 60 * 1000);
  const planDoc = {
    _id: new mongoose.Types.ObjectId(),
    roomId,
    courseId,
    teacherId,
    currentSegmentIndex: 1,
    segments: [
      {
        order: 0,
        title: 'Repaso inicial',
        type: 'exposicion',
        plannedDurationMin: 10,
        objective: 'Recordar conceptos',
        anticipatedDifficulty: false,
        status: 'completed',
        startedAt: new Date(Date.now() - 30 * 60 * 1000),
        endedAt: startedAt,
        actualDurationMin: 15,
      },
      {
        order: 1,
        title: 'Laboratorio de Sockets',
        type: 'actividad',
        plannedDurationMin: 20,
        objective: 'Implementar cliente',
        anticipatedDifficulty: true,
        status: 'active',
        startedAt,
        endedAt: null,
        actualDurationMin: null,
      },
    ],
    async save() {
      return this;
    },
  };

  let patchedRoomChanges = null;
  let clearedDashboardRoomId = null;
  let savedReportPayload = null;

  t.mock.method(RoomService.prototype, 'getById', async () => ({
    _id: roomId,
    name: 'Sesión Híbrida 3',
    code: 'END1',
    courseId,
    status: true,
    users: ['u1', 'u2', 'u3', 'u4'],
  }));
  t.mock.method(RoomService.prototype, 'patch', async (id, changes) => {
    patchedRoomChanges = { id, changes };
    return {
      _id: id,
      name: 'Sesión Híbrida 3',
      code: 'END1',
      courseId,
      users: ['u1', 'u2', 'u3', 'u4'],
      ...changes,
    };
  });
  t.mock.method(SessionPlan, 'findOne', async () => planDoc);
  t.mock.method(DashboardActivityService.prototype, 'clearIntervalByRoomId', (id) => {
    clearedDashboardRoomId = String(id);
  });

  // Register real watchers in InactiveTimeService for two rooms and verify only roomId is stopped
  const inactiveTimeService = new InactiveTimeService();
  t.mock.method(InactiveTime, 'findOneAndUpdate', async () => ({ active: true }));
  t.mock.method(InactiveTime, 'updateMany', async () => ({ modifiedCount: 2 }));
  await inactiveTimeService.initTimer('u1', { id: 'c1', connected: true }, roomId);
  await inactiveTimeService.initTimer('u2', { id: 'c2', connected: true }, roomId);
  await inactiveTimeService.initTimer('other-u', { id: 'c3', connected: true }, otherRoomId);
  t.after(() => inactiveTimeService.stopAllTimers());

  t.mock.method(SegmentQuickResponse, 'find', async () => [
    { roomId, segmentIndex: 0, userId: 'u1', modality: 'aula', comprehension: 0, affective: 0 },
    { roomId, segmentIndex: 0, userId: 'u2', modality: 'distancia', comprehension: 0, affective: 0 },
    { roomId, segmentIndex: 1, userId: 'u1', modality: 'aula', comprehension: 0, affective: 0 },
    { roomId, segmentIndex: 1, userId: 'u2', modality: 'aula', comprehension: 0, affective: 1 },
    { roomId, segmentIndex: 1, userId: 'u3', modality: 'distancia', comprehension: 1, affective: 1 },
    { roomId, segmentIndex: 1, userId: 'u4', modality: 'distancia', comprehension: 1, affective: 0 },
  ]);
  t.mock.method(RecordActivity, 'find', async () => [
    { roomId, segmentIndex: 1, userId: 'u3', modality: 'distancia', activityType: 'i dont get it' },
    { roomId, segmentIndex: 1, userId: 'u4', modality: 'distancia', activityType: 'emotion', text: 'sad' },
  ]);
  t.mock.method(CourseService.prototype, 'getById', async () => ({
    _id: courseId,
    name: 'Redes Avanzadas',
    code: 'RED-302',
    modality: 'hybrid',
  }));
  t.mock.method(CourseService.prototype, 'getCourseHistory', async () => ({
    closedSessionsCount: 2,
    bayesianPrior: {
      comprehension: { alpha: 3, beta: 9, successes: 2, trials: 10, meanRate: 0.25 },
      affective: { alpha: 2, beta: 10, successes: 1, trials: 10, meanRate: 0.1667 },
    },
  }));
  t.mock.method(SessionReport, 'findOne', async () => null);
  t.mock.method(SessionReport, 'countDocuments', async () => 2);
  t.mock.method(SessionReport, 'findOneAndUpdate', async (_filter, update) => {
    savedReportPayload = update.$set;
    return { _id: new mongoose.Types.ObjectId(), ...update.$set, teacherModifiedNextPlan: null };
  });

  // Simulate analytics service offline
  const originalFetch = global.fetch;
  global.fetch = async () => {
    throw new Error('ECONNREFUSED');
  };
  t.after(() => {
    global.fetch = originalFetch;
  });

  delete require.cache[require.resolve('../src/socketio/session-lifecycle.event.controller')];
  const { registerSessionLifecycleEvents } = require('../src/socketio/session-lifecycle.event.controller');

  const { io, roomEmissions, makeClient } = createMockSocketAndIo();
  const adminClient = makeClient('admin-end');
  adminClient.data = { userId: String(teacherId), rol: 'ADMIN_ROLE', roomCode: 'END1' };
  registerSessionLifecycleEvents(io, adminClient);

  await adminClient.trigger('endSession', { roomId: String(roomId) });

  // 1. Last active segment closed with actualDurationMin
  assert.equal(planDoc.segments[1].status, 'completed');
  assert.ok(planDoc.segments[1].endedAt instanceof Date);
  assert.ok(planDoc.segments[1].actualDurationMin >= 14.9);

  // 2. Room patched to status: false + endedAt
  assert.equal(String(patchedRoomChanges.id), String(roomId));
  assert.equal(patchedRoomChanges.changes.status, false);
  assert.ok(patchedRoomChanges.changes.endedAt instanceof Date);

  // 3. Intervals stopped only for this room (1 watcher from otherRoomId remains)
  assert.equal(clearedDashboardRoomId, String(roomId));
  assert.equal(inactiveTimeService.getActiveWatchersCount(), 1);

  // 4. Aggregated data & local fallback persisted in SessionReport
  assert.ok(savedReportPayload);
  assert.equal(savedReportPayload.sessionNumber, 3);
  assert.equal(savedReportPayload.narrativeSource, 'template');
  assert.equal(savedReportPayload.passedVerification, true);
  assert.equal(savedReportPayload.segmentsAnalysis.length, 2);

  const seg1Analysis = savedReportPayload.segmentsAnalysis[1];
  assert.equal(seg1Analysis.rawMetrics.connectedCount, 4);
  assert.equal(seg1Analysis.rawMetrics.quickResponses.total, 4);
  assert.equal(seg1Analysis.rawMetrics.quickResponses.incomprehensionRate, 0.5);
  assert.equal(seg1Analysis.rawMetrics.modalityBreakdown.aula.incomprehensionRate, 0);
  assert.equal(seg1Analysis.rawMetrics.modalityBreakdown.distancia.incomprehensionRate, 1);
  assert.equal(seg1Analysis.rawMetrics.activities.negativeEmotionsCount, 1);
  assert.equal(seg1Analysis.analytics.source, 'local_fallback');
  assert.equal(seg1Analysis.analytics.modalityGap.incomprehensionDelta, 1);

  // 5. sessionEnded emitted to both student room and admin room
  const endedEvents = roomEmissions.filter((e) => e.event === 'sessionEnded');
  assert.equal(endedEvents.length, 2);
  const studentEnded = endedEvents.find((e) => e.room === 'END1');
  const adminEnded = endedEvents.find((e) => e.room === 'END1_AD');
  assert.ok(studentEnded);
  assert.ok(adminEnded);
  assert.equal(adminEnded.payload.reportSaved, true);
  assert.equal(adminEnded.payload.report.sessionNumber, 3);
});

test('MoTE-2 Analytics Service Integration: finalizeAndSaveReport stores remote LLM response when ANALYTICS_URL responds 200 OK', async (t) => {
  const roomId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  let capturedRequest = null;

  t.mock.method(SegmentQuickResponse, 'find', async () => []);
  t.mock.method(RecordActivity, 'find', async () => []);
  t.mock.method(CourseService.prototype, 'getById', async () => ({
    _id: courseId,
    name: 'IA Aplicada',
    code: 'IA-101',
    modality: 'online',
  }));
  t.mock.method(CourseService.prototype, 'getCourseHistory', async () => ({
    closedSessionsCount: 0,
    bayesianPrior: {
      comprehension: { alpha: 1, beta: 1, successes: 0, trials: 0, meanRate: 0.5 },
      affective: { alpha: 1, beta: 1, successes: 0, trials: 0, meanRate: 0.5 },
    },
  }));
  t.mock.method(SessionReport, 'findOne', async () => null);
  t.mock.method(SessionReport, 'countDocuments', async () => 0);
  t.mock.method(SessionReport, 'findOneAndUpdate', async (_filter, update) => ({
    _id: new mongoose.Types.ObjectId(),
    ...update.$set,
    teacherModifiedNextPlan: null,
  }));

  const mockFetch = async (url, opts) => {
    capturedRequest = { url, body: JSON.parse(opts.body) };
    return {
      ok: true,
      async json() {
        return {
          segmentsAnalysis: [{ segmentIndex: 0, analytics: { source: 'bayesian_service' } }],
          narrativeText: 'Narrativa verificada generada por LLM.',
          narrativeSource: 'llm',
          passedVerification: true,
        };
      },
    };
  };

  const reportService = new SessionReportService();
  const result = await reportService.finalizeAndSaveReport({
    room: { _id: roomId, name: 'Sesión 1', courseId, users: ['u1'] },
    sessionPlan: {
      courseId,
      segments: [{ order: 0, title: 'Tema 1', type: 'exposicion', plannedDurationMin: 15 }],
    },
    fetchFn: mockFetch,
    analyticsUrl: 'http://mote-analytics:8000',
  });

  assert.equal(capturedRequest.url, 'http://mote-analytics:8000/api/v1/analyze-session');
  assert.equal(capturedRequest.body.sessionNumber, 1);
  assert.equal(result.saved, true);
  assert.equal(result.report.narrativeSource, 'llm');
  assert.equal(result.report.narrativeText, 'Narrativa verificada generada por LLM.');
});

test('MoTE-2 Analytics Service Timeout: invokeAnalyticsService defaults AbortController timeout to 15000 ms', async (t) => {
  const scheduledDelays = [];
  const originalSetTimeout = global.setTimeout;
  t.mock.method(global, 'setTimeout', (fn, delay, ...args) => {
    scheduledDelays.push(delay);
    return originalSetTimeout(fn, delay, ...args);
  });

  const reportService = new SessionReportService();
  const response = await reportService.invokeAnalyticsService(
    { sessionNumber: 1, segments: [] },
    {
      analyticsUrl: 'http://mote-analytics:8000',
      fetchFn: async (_url, opts) => {
        assert.ok(opts.signal instanceof AbortSignal);
        return {
          ok: true,
          async json() {
            return {
              segmentsAnalysis: [],
              narrativeText: 'Resumen de prueba.',
              narrativeSource: 'template',
              passedVerification: true,
            };
          },
        };
      },
    }
  );

  assert.equal(scheduledDelays[0], 15000);
  assert.equal(response.narrativeSource, 'template');
  assert.equal(response.passedVerification, true);
});

test('MoTE-2 REST API Integration: courses, session-plans, and session-reports enforce JWT, ADMIN_ROLE, Joi DTOs, and Bayesian history aggregation', async (t) => {
  const app = createApp();
  const request = createTestClient(app);

  const teacherId = new mongoose.Types.ObjectId().toString();
  const studentId = new mongoose.Types.ObjectId().toString();
  const courseId = new mongoose.Types.ObjectId();
  const roomId = new mongoose.Types.ObjectId();

  t.mock.method(UserService.prototype, 'getById', async (id) => {
    if (String(id) === teacherId) {
      return { _id: teacherId, rol: 'ADMIN_ROLE', status: true };
    }
    return null;
  });

  const adminToken = await generateJWT(teacherId, 'ADMIN_ROLE');
  const studentToken = await generateJWT(studentId, 'USER_ROLE', {
    guest: true,
    roomId: String(roomId),
  });

  // 1. Unauthenticated requests -> 401
  assert.equal((await request('/courses')).status, 401);
  assert.equal((await request(`/session-plans/room/${roomId}`)).status, 401);
  assert.equal((await request(`/session-reports/room/${roomId}`)).status, 401);

  // 2. Student forbidden on teacher-only endpoints -> 403
  assert.equal(
    (
      await request('/courses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${studentToken}` },
        body: { name: 'Curso No Autorizado', modality: 'online' },
      })
    ).status,
    403
  );
  assert.equal(
    (
      await request(`/session-reports/room/${roomId}`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      })
    ).status,
    403
  );

  // 3. POST /courses + GET /courses + GET /courses/:id/history
  t.mock.method(CourseService.prototype, 'create', async (payload) => ({
    _id: courseId,
    ...payload,
    active: true,
    createdAt: new Date(),
  }));
  t.mock.method(CourseService.prototype, 'getByTeacher', async (tid) => [
    { _id: courseId, name: 'Algoritmos', code: 'ALG-201', teacherId: tid, modality: 'hybrid' },
  ]);
  t.mock.method(CourseService.prototype, 'getById', async (id) =>
    String(id) === String(courseId)
      ? { _id: courseId, name: 'Algoritmos', code: 'ALG-201', teacherId, modality: 'hybrid' }
      : null
  );
  t.mock.method(SessionReport, 'find', () => ({
    sort: async () => [
      {
        _id: new mongoose.Types.ObjectId(),
        roomId: new mongoose.Types.ObjectId(),
        courseId,
        sessionNumber: 1,
        generatedAt: new Date('2026-12-01T15:00:00.000Z'),
        teacherModifiedNextPlan: true,
        segmentsAnalysis: [
          {
            type: 'exposicion',
            rawMetrics: {
              type: 'exposicion',
              quickResponses: { total: 10, incomprehensionCount: 3, negativeAffectCount: 2 },
            },
          },
          {
            type: 'actividad',
            rawMetrics: {
              type: 'actividad',
              quickResponses: { total: 10, incomprehensionCount: 1, negativeAffectCount: 1 },
            },
          },
        ],
      },
    ],
  }));

  const badCourseRes = await request('/courses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { name: 'Curso Malo', modality: 'invalid' },
  });
  assert.equal(badCourseRes.status, 400);

  const createCourseRes = await request('/courses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { name: 'Algoritmos', code: 'ALG-201', modality: 'hybrid' },
  });
  assert.equal(createCourseRes.status, 201);
  assert.equal(createCourseRes.body.teacherId, teacherId);

  const listCoursesRes = await request('/courses', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(listCoursesRes.status, 200);
  assert.equal(listCoursesRes.body.length, 1);

  const historyRes = await request(`/courses/${courseId}/history`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(historyRes.status, 200);
  assert.equal(historyRes.body.closedSessionsCount, 1);
  assert.equal(historyRes.body.totals.totalQuickResponses, 20);
  assert.equal(historyRes.body.totals.incomprehensionCount, 4);
  assert.equal(historyRes.body.totals.negativeAffectCount, 3);
  assert.equal(historyRes.body.bayesianPrior.comprehension.alpha, 5);
  assert.equal(historyRes.body.bayesianPrior.comprehension.beta, 17);
  assert.equal(historyRes.body.bySegmentType.exposicion.incomprehensionRate, 0.3);

  // 4. POST /session-plans (creates room + initializes dashboards + creates plan) & GET /session-plans/room/:roomId
  let dashboardsInit = 0;
  t.mock.method(RoomService.prototype, 'create', async (name, cid) => ({
    _id: roomId,
    name,
    code: 'PL01',
    courseId: cid,
    status: true,
  }));
  t.mock.method(DashboardEmotionsService.prototype, 'create', async () => {
    dashboardsInit += 1;
  });
  t.mock.method(DashboardActivityService.prototype, 'createAll', async () => {
    dashboardsInit += 1;
  });
  t.mock.method(DashboardPollResponseService.prototype, 'create', async () => {
    dashboardsInit += 1;
  });
  t.mock.method(SessionPlanService.prototype, 'create', async (payload) => ({
    _id: new mongoose.Types.ObjectId(),
    ...payload,
    currentSegmentIndex: -1,
  }));
  t.mock.method(SessionPlanService.prototype, 'getByRoomId', async (id) => ({
    roomId: id,
    courseId,
    currentSegmentIndex: 0,
    segments: [{ order: 0, title: 'Inicio', type: 'exposicion', plannedDurationMin: 15 }],
  }));

  const createPlanRes = await request('/session-plans', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      courseId: String(courseId),
      roomName: 'Clase 1 - Grafos',
      segments: [
        {
          order: 0,
          title: 'Introducción a grafos',
          type: 'exposicion',
          plannedDurationMin: 15,
          objective: 'Representaciones',
          anticipatedDifficulty: false,
        },
      ],
    },
  });
  assert.equal(createPlanRes.status, 201);
  assert.equal(dashboardsInit, 3);
  assert.equal(createPlanRes.body.room.code, 'PL01');
  assert.equal(createPlanRes.body.sessionPlan.currentSegmentIndex, -1);

  const getPlanAsStudent = await request(`/session-plans/room/${roomId}`, {
    headers: { Authorization: `Bearer ${studentToken}` },
  });
  assert.equal(getPlanAsStudent.status, 200);
  assert.equal(getPlanAsStudent.body.currentSegmentIndex, 0);

  // Flow B: attach plan to existing roomId
  const existingRoomId = new mongoose.Types.ObjectId();
  t.mock.method(RoomService.prototype, 'getById', async (id) =>
    String(id) === String(existingRoomId)
      ? { _id: existingRoomId, name: 'Sala Previa', code: 'EX01', courseId: null, status: true }
      : null
  );
  t.mock.method(RoomService.prototype, 'patch', async (id, changes) => ({
    _id: id,
    name: 'Sala Previa',
    code: 'EX01',
    status: true,
    ...changes,
  }));

  const attachPlanRes = await request('/session-plans', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      courseId: String(courseId),
      roomId: String(existingRoomId),
      segments: [
        {
          order: 0,
          title: 'Repaso rápido',
          type: 'discusion',
          plannedDurationMin: 10,
        },
      ],
    },
  });
  assert.equal(attachPlanRes.status, 201);
  assert.equal(attachPlanRes.body.room.code, 'EX01');
  assert.equal(String(attachPlanRes.body.room.courseId), String(courseId));

  // 5. GET /session-reports/room/:roomId & PATCH /session-reports/room/:roomId/feedback
  t.mock.method(SessionReport, 'findOne', async () => ({
    _id: new mongoose.Types.ObjectId(),
    roomId,
    courseId,
    sessionNumber: 1,
    narrativeSource: 'template',
    teacherModifiedNextPlan: null,
  }));
  t.mock.method(SessionReport, 'findOneAndUpdate', async (_filter, update) => ({
    _id: new mongoose.Types.ObjectId(),
    roomId,
    courseId,
    sessionNumber: 1,
    teacherModifiedNextPlan: update.$set.teacherModifiedNextPlan,
  }));

  const getReportRes = await request(`/session-reports/room/${roomId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(getReportRes.status, 200);
  assert.equal(getReportRes.body.sessionNumber, 1);
  assert.equal(getReportRes.body.courseName, 'Algoritmos');
  assert.equal(getReportRes.body.courseCode, 'ALG-201');

  // 5b. GET /session-reports (all & filtered by courseId) + RBAC
  assert.equal((await request('/session-reports')).status, 401);
  assert.equal(
    (
      await request('/session-reports', {
        headers: { Authorization: `Bearer ${studentToken}` },
      })
    ).status,
    403
  );
  assert.equal(
    (
      await request('/session-reports?courseId=invalid-id', {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).status,
    400
  );

  t.mock.method(SessionReport, 'find', () => ({
    sort: async () => [
      {
        _id: new mongoose.Types.ObjectId(),
        roomId,
        courseId,
        sessionNumber: 2,
        generatedAt: new Date('2026-12-06T16:00:00.000Z'),
        narrativeSource: 'llm',
        passedVerification: true,
        teacherModifiedNextPlan: null,
        segmentsAnalysis: [
          {
            classification: 'sin_alertas',
            rawMetrics: { quickResponses: { total: 20, incomprehensionCount: 1, negativeAffectCount: 1 } },
          },
          {
            classification: 'atencion_sugerida',
            rawMetrics: { quickResponses: { total: 20, incomprehensionCount: 12, negativeAffectCount: 10 } },
          },
          {
            classification: 'datos_insuficientes',
            rawMetrics: { quickResponses: { total: 3, incomprehensionCount: 0, negativeAffectCount: 0 } },
          },
        ],
      },
    ],
  }));

  const listReportsRes = await request(`/session-reports?courseId=${courseId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(listReportsRes.status, 200);
  assert.equal(listReportsRes.body.length, 1);
  assert.equal(listReportsRes.body[0].courseName, 'Algoritmos');
  assert.equal(listReportsRes.body[0].totalQuickResponses, 43);
  assert.equal(listReportsRes.body[0].overallStatus, 'atencion_sugerida');
  assert.equal(listReportsRes.body[0].alertSegmentsCount, 1);
  assert.equal(listReportsRes.body[0].okSegmentsCount, 1);
  assert.equal(listReportsRes.body[0].insufficientSegmentsCount, 1);
  assert.equal(listReportsRes.body[0].narrativeSource, 'llm');

  const badFeedbackRes = await request(`/session-reports/room/${roomId}/feedback`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { teacherModifiedNextPlan: 'yes' },
  });
  assert.equal(badFeedbackRes.status, 400);

  const feedbackRes = await request(`/session-reports/room/${roomId}/feedback`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { teacherModifiedNextPlan: true },
  });
  assert.equal(feedbackRes.status, 200);
  assert.equal(feedbackRes.body.teacherModifiedNextPlan, true);
});
