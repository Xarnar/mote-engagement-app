const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Buffer } = require('node:buffer');
const { Duplex } = require('node:stream');
const mongoose = require('mongoose');

const config = require('../src/config/config');
if (!config.secretPrivateKey) {
  config.secretPrivateKey = 'test-secret-private-key-mote';
}

const createApp = require('../src/app');
const { generateJWT, verifyRawJWT } = require('../src/helpers/generate-jwt.helper');
const UserService = require('../src/services/user.service');
const AuthService = require('../src/services/auth.service');
const RoomService = require('../src/services/room.service');
const PollService = require('../src/services/poll.service');
const { DashboardEmotionsService } = require('../src/services/dashboard-emotions.service');
const { DashboardActivityService } = require('../src/services/dashboard-activity.service');
const { DashboardPollResponseService } = require('../src/services/dashboard-poll-response.service');

async function startTestServer() {
  const app = createApp();

  async function request(path, { method = 'GET', headers = {}, body } = {}) {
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
        } catch (err) {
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
  }

  return { request };
}

test('HTTP Integration: protected REST routes reject missing or invalid JWT with 401', async (t) => {
  const { request } = await startTestServer(t);

  const noTokenRoom = await request('/room');
  assert.equal(noTokenRoom.status, 401);

  const badTokenRoom = await request('/room', {
    headers: { Authorization: 'Bearer invalid.jwt.token' },
  });
  assert.equal(badTokenRoom.status, 401);

  const noTokenPolls = await request('/polls');
  assert.equal(noTokenPolls.status, 401);

  const noTokenCreateRoom = await request('/room', {
    method: 'POST',
    body: { name: 'Clase de Redes' },
  });
  assert.equal(noTokenCreateRoom.status, 401);
});

test('HTTP Integration: role-based access enforces ADMIN_ROLE vs guest USER_ROLE on REST endpoints', async (t) => {
  const { request } = await startTestServer(t);

  t.mock.method(PollService.prototype, 'getAll', async () => [
    { _id: '65ce996e09f052e45a26d400', pollTitle: 'Encuesta Semanal' },
  ]);

  const studentId = new mongoose.Types.ObjectId().toString();
  const roomId = new mongoose.Types.ObjectId().toString();
  const guestStudentToken = await generateJWT(studentId, 'USER_ROLE', {
    guest: true,
    roomId,
  });

  const studentGetPolls = await request('/polls', {
    headers: { Authorization: `Bearer ${guestStudentToken}` },
  });
  assert.equal(studentGetPolls.status, 200);
  assert.equal(studentGetPolls.body.length, 1);

  const studentCreateRoom = await request('/room', {
    method: 'POST',
    headers: { Authorization: `Bearer ${guestStudentToken}` },
    body: { name: 'Intento Estudiante' },
  });
  assert.equal(studentCreateRoom.status, 403);

  const studentDeleteRoom = await request(`/room/${roomId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${guestStudentToken}` },
  });
  assert.equal(studentDeleteRoom.status, 403);
});

test('HTTP Integration: POST /api/v1/room validates DTO and initializes all three dashboard collections for ADMIN_ROLE', async (t) => {
  const { request } = await startTestServer(t);

  const adminId = new mongoose.Types.ObjectId().toString();
  const createdRoomId = new mongoose.Types.ObjectId();
  const initializedDashboards = {
    emotions: [],
    activities: [],
    polls: [],
  };

  t.mock.method(UserService.prototype, 'getById', async (id) => {
    if (String(id) === adminId) {
      return { _id: adminId, rol: 'ADMIN_ROLE', status: true };
    }
    return null;
  });

  t.mock.method(RoomService.prototype, 'create', async (name) => ({
    _id: createdRoomId,
    name,
    code: 'UC26',
    status: true,
  }));

  t.mock.method(DashboardEmotionsService.prototype, 'create', async (payload) => {
    initializedDashboards.emotions.push(payload);
    return payload;
  });

  t.mock.method(DashboardActivityService.prototype, 'createAll', async (roomId) => {
    initializedDashboards.activities.push(roomId);
  });

  t.mock.method(DashboardPollResponseService.prototype, 'create', async (payload) => {
    initializedDashboards.polls.push(payload);
    return payload;
  });

  const adminToken = await generateJWT(adminId, 'ADMIN_ROLE');

  const invalidRes = await request('/room', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { name: '' },
  });
  assert.equal(invalidRes.status, 400);

  const validRes = await request('/room', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: { name: 'Ingeniería de Software II' },
  });

  assert.equal(validRes.status, 201);
  assert.equal(validRes.body.name, 'Ingeniería de Software II');
  assert.equal(validRes.body.code, 'UC26');
  assert.equal(initializedDashboards.emotions.length, 1);
  assert.equal(String(initializedDashboards.emotions[0].roomId), String(createdRoomId));
  assert.equal(initializedDashboards.activities.length, 1);
  assert.equal(String(initializedDashboards.activities[0]), String(createdRoomId));
  assert.equal(initializedDashboards.polls.length, 1);
  assert.equal(String(initializedDashboards.polls[0].roomId), String(createdRoomId));
});

test('HTTP Integration: GET /api/v1/room/:roomCode/exists issues ephemeral guest JWT and reuses session on reload without DB user creation', async (t) => {
  const { request } = await startTestServer(t);
  const existingRoomId = new mongoose.Types.ObjectId();

  let dbUserCreated = false;
  t.mock.method(UserService.prototype, 'create', async () => {
    dbUserCreated = true;
    return {};
  });

  t.mock.method(RoomService.prototype, 'exists', async (code) => {
    if (code === 'V5pv') {
      return { _id: existingRoomId, code: 'V5pv', status: true };
    }
    return null;
  });

  const missingRoomRes = await request('/room/NOPE/exists');
  assert.equal(missingRoomRes.status, 200);
  assert.deepEqual(missingRoomRes.body, { ok: false });

  const firstJoinRes = await request('/room/V5pv/exists');
  assert.equal(firstJoinRes.status, 200);
  assert.equal(firstJoinRes.body.ok, true);
  assert.equal(firstJoinRes.body.roomId, String(existingRoomId));
  assert.ok(mongoose.Types.ObjectId.isValid(firstJoinRes.body.userId));

  const decodedGuest = verifyRawJWT(firstJoinRes.body.token);
  assert.equal(decodedGuest.rol, 'USER_ROLE');
  assert.equal(decodedGuest.guest, true);
  assert.equal(decodedGuest.roomId, String(existingRoomId));
  assert.equal(dbUserCreated, false);

  const reloadRes = await request('/room/V5pv/exists', {
    headers: { Authorization: `Bearer ${firstJoinRes.body.token}` },
  });
  assert.equal(reloadRes.status, 200);
  assert.equal(reloadRes.body.userId, firstJoinRes.body.userId);
  assert.equal(reloadRes.body.token, firstJoinRes.body.token);
  assert.equal(dbUserCreated, false);
});

test('HTTP Integration: POST /api/v1/auth/login enforces googleLoginDto and returns JWT through Express router', async (t) => {
  const { request } = await startTestServer(t);

  t.mock.method(AuthService.prototype, 'loginWithGoogle', async (idToken) => ({
    ok: true,
    token: `signed-for-${idToken}`,
    userId: '507f1f77bcf86cd799439011',
    rol: 'ADMIN_ROLE',
  }));

  const forgedRoleAttempt = await request('/auth/login', {
    method: 'POST',
    body: { email: 'hacker@example.com', rol: 'ADMIN_ROLE' },
  });
  assert.equal(forgedRoleAttempt.status, 400);

  const validLogin = await request('/auth/login', {
    method: 'POST',
    body: { idToken: 'google-oauth-id-token-123456' },
  });
  assert.equal(validLogin.status, 200);
  assert.deepEqual(validLogin.body, {
    ok: true,
    token: 'signed-for-google-oauth-id-token-123456',
    userId: '507f1f77bcf86cd799439011',
    rol: 'ADMIN_ROLE',
  });
});
