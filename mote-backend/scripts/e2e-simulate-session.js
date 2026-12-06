#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * MoTE-2 — Prueba End-to-End (E2E) multi-estudiante contra el stack Docker.
 *
 * Flujo:
 *  1. Autentica un docente (TEACHER_JWT, GOOGLE_ID_TOKEN o provisión local vía MongoDB + JWT).
 *  2. Crea un curso híbrido (POST /api/v1/courses).
 *  3. Crea una sesión planificada con 3 segmentos (POST /api/v1/session-plans).
 *  4. Conecta 1 docente y 20 estudiantes simulados vía Socket.IO (12 en aula, 8 en distancia).
 *  5. Avanza los 3 segmentos y envía respuestas rápidas:
 *     - Segmento 1 ("Introducción y conceptos clave"): 20 respuestas (1 inc, 1 af neg) -> sin_alertas
 *     - Segmento 2 ("Resolución de ejercicios avanzados"): 20 respuestas (12 inc, 10 af neg) -> atencion_sugerida
 *     - Segmento 3 ("Cierre y síntesis final"): 3 respuestas (2 aula, 1 distancia) -> datos_insuficientes
 *  6. Ejecuta `endSession`, verifica persistencia REST e imprime el `SessionReport` resultante
 *     (confirmando `narrativeSource: 'llm'` cuando GEMINI_API_KEY está activa).
 *
 * Uso:
 *   node scripts/e2e-simulate-session.js
 *   node scripts/e2e-simulate-session.js --base-url http://localhost:3000 --require-llm
 *   node scripts/e2e-simulate-session.js --token <ADMIN_JWT>
 *   node scripts/e2e-simulate-session.js --google-id-token <GOOGLE_ID_TOKEN>
 *   node scripts/e2e-simulate-session.js --cleanup
 */

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const dotenv = require('dotenv');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { io } = require('socket.io-client');

// Cargar .env raíz (y respaldo dev.env) sin sobrescribir variables ya definidas en el entorno
const ROOT_ENV_PATH = path.resolve(__dirname, '..', '..', '.env');
const DEV_ENV_PATH = path.resolve(__dirname, '..', 'dev.env');
if (fs.existsSync(ROOT_ENV_PATH)) {
  dotenv.config({ path: ROOT_ENV_PATH, override: false });
}
if (fs.existsSync(DEV_ENV_PATH)) {
  dotenv.config({ path: DEV_ENV_PATH, override: false });
}

const PLACEHOLDER_KEYS = new Set([
  '',
  'clave',
  'tu_gemini_api_key_aqui',
  'your_gemini_api_key',
  'your_api_key',
  'change_me',
  'changeme',
  'none',
  'null',
]);

function parseArgs(argv) {
  const opts = {
    baseUrl: process.env.E2E_BASE_URL || 'http://localhost:3000',
    token: process.env.TEACHER_JWT || '',
    googleIdToken: process.env.GOOGLE_ID_TOKEN || '',
    teacherEmail: process.env.E2E_TEACHER_EMAIL || 'e2e.docente@mote.local',
    requireLlm: process.env.REQUIRE_LLM === 'true',
    cleanup: false,
    jsonOnly: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base-url' && argv[i + 1]) {
      opts.baseUrl = argv[++i];
    } else if (arg === '--token' && argv[i + 1]) {
      opts.token = argv[++i];
    } else if (arg === '--google-id-token' && argv[i + 1]) {
      opts.googleIdToken = argv[++i];
    } else if (arg === '--teacher-email' && argv[i + 1]) {
      opts.teacherEmail = argv[++i];
    } else if (arg === '--require-llm') {
      opts.requireLlm = true;
    } else if (arg === '--cleanup') {
      opts.cleanup = true;
    } else if (arg === '--json-only') {
      opts.jsonOnly = true;
    }
  }

  opts.baseUrl = opts.baseUrl.replace(/\/+$/, '');
  return opts;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function hasConfiguredGeminiKey() {
  const provider = (process.env.LLM_PROVIDER || 'gemini').trim().toLowerCase();
  const key = (process.env.GEMINI_API_KEY || '').trim().toLowerCase();
  return provider === 'gemini' && !PLACEHOLDER_KEYS.has(key);
}

function resolveMongoUri() {
  const user = encodeURIComponent(process.env.MONGO_USER || 'root');
  const password = encodeURIComponent(process.env.MONGO_PASSWORD || 'root123');
  const rawHost = process.env.E2E_MONGO_HOST || process.env.MONGO_HOST || 'localhost';
  const host = rawHost === 'mongodb' && !process.env.E2E_MONGO_HOST ? 'localhost' : rawHost;
  const port = process.env.E2E_MONGO_PORT || process.env.MONGO_PORT || '27017';
  const dbName = process.env.MONGO_DB || 'engagement';
  return {
    uri: `mongodb://${user}:${password}@${host}:${port}/${dbName}?authSource=admin&readPreference=primary`,
    display: `${host}:${port}/${dbName}`,
  };
}

async function apiRequest(baseUrl, endpoint, { method = 'GET', token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }

  if (!response.ok) {
    const msg =
      parsed && typeof parsed === 'object'
        ? parsed.message || JSON.stringify(parsed)
        : String(parsed);
    throw new Error(`HTTP ${response.status} en ${method} ${endpoint}: ${msg}`);
  }
  return parsed;
}

async function authenticateTeacher(opts) {
  if (opts.token) {
    return { token: opts.token.trim(), authMode: 'TEACHER_JWT' };
  }

  if (opts.googleIdToken) {
    const res = await apiRequest(opts.baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { idToken: opts.googleIdToken.trim() },
    });
    if (!res || !res.ok || !res.token) {
      throw new Error('La autenticación vía Google ID Token no devolvió un JWT válido.');
    }
    return { token: res.token, userId: res.userId, authMode: 'google_login' };
  }

  const jwtSecret = process.env.SECRETRPRIVATEKEY || 'change_me_jwt_secret';
  const { uri, display } = resolveMongoUri();
  const User = require('../src/database/entities/user.entity');

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  try {
    const teacher = await User.findOneAndUpdate(
      { email: opts.teacherEmail },
      {
        $set: {
          name: 'Docente Simulación E2E',
          email: opts.teacherEmail,
          rol: 'ADMIN_ROLE',
          status: true,
        },
        $setOnInsert: {
          google: false,
        },
      },
      { upsert: true, new: true }
    );

    const token = jwt.sign(
      { uuid: String(teacher._id), rol: 'ADMIN_ROLE' },
      jwtSecret,
      { expiresIn: '2h' }
    );

    return {
      token,
      userId: String(teacher._id),
      authMode: `local_admin_jwt (${display})`,
    };
  } finally {
    await mongoose.disconnect();
  }
}

async function cleanupSimulatedRecords({ courseId, roomId }) {
  const { uri } = resolveMongoUri();
  const Course = require('../src/database/entities/course.entity');
  const Room = require('../src/database/entities/room.entity');
  const SessionPlan = require('../src/database/entities/session-plan.entity');
  const SegmentQuickResponse = require('../src/database/entities/segment-quick-response.entity');
  const SessionReport = require('../src/database/entities/session-report.entity');
  const { RecordActivity } = require('../src/database/entities/record-activity.entity');

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  try {
    if (roomId) {
      await Promise.all([
        SessionReport.deleteMany({ roomId }),
        SegmentQuickResponse.deleteMany({ roomId }),
        SessionPlan.deleteMany({ roomId }),
        RecordActivity.deleteMany({ roomId }),
        Room.deleteOne({ _id: roomId }),
      ]);
    }
    if (courseId) {
      await Course.deleteOne({ _id: courseId });
    }
  } finally {
    await mongoose.disconnect();
  }
}

function waitForEvent(socket, eventName, predicate = () => true, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, onEvent);
      socket.off('error', onError);
      reject(new Error(`Timeout (${timeoutMs} ms) esperando evento '${eventName}'`));
    }, timeoutMs);

    const onEvent = (payload) => {
      try {
        if (predicate(payload)) {
          clearTimeout(timer);
          socket.off(eventName, onEvent);
          socket.off('error', onError);
          resolve(payload);
        }
      } catch (err) {
        clearTimeout(timer);
        socket.off(eventName, onEvent);
        socket.off('error', onError);
        reject(err);
      }
    };

    const onError = (errPayload) => {
      const msg = typeof errPayload === 'string' ? errPayload : JSON.stringify(errPayload);
      clearTimeout(timer);
      socket.off(eventName, onEvent);
      socket.off('error', onError);
      reject(new Error(`Error Socket.IO mientras esperaba '${eventName}': ${msg}`));
    };

    socket.on(eventName, onEvent);
    socket.on('error', onError);
  });
}

async function connectSocket(baseUrl, label) {
  const socket = io(baseUrl, {
    transports: ['websocket', 'polling'],
    reconnection: false,
    timeout: 10000,
    forceNew: true,
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error(`Timeout conectando socket '${label}' a ${baseUrl}`));
    }, 10000);

    socket.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      socket.close();
      reject(new Error(`Error conectando socket '${label}': ${err.message}`));
    });
  });

  return socket;
}

async function joinRoomAndWait(socket, payload) {
  const successPromise = waitForEvent(
    socket,
    'success',
    (msg) => typeof msg === 'string' && msg.includes('authorized'),
    10000
  );
  socket.emit('joinRoom', payload);
  await successPromise;
}

async function submitBatchQuickPoll({
  teacherSocket,
  roomId,
  roomCode,
  segmentIndex,
  submissions,
}) {
  const expectedCount = submissions.length;
  const progressDone = waitForEvent(
    teacherSocket,
    'quickPollProgress',
    (ev) => ev && ev.segmentIndex === segmentIndex && ev.respondedCount === expectedCount,
    15000
  );

  // Enviar respuestas de cada estudiante y esperar confirmación individual
  await Promise.all(
    submissions.map(async ({ student, comprehension, affective }) => {
      const ack = waitForEvent(
        student.socket,
        'success',
        (msg) => typeof msg === 'string' && msg.includes('Quick poll response saved'),
        12000
      );
      student.socket.emit('submitQuickPoll', {
        roomId,
        roomCode,
        segmentIndex,
        modality: student.modality,
        comprehension,
        affective,
        token: student.token,
      });
      await ack;
    })
  );

  return await progressDone;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const log = (...args) => {
    if (!opts.jsonOnly) {
      console.log(...args);
    }
  };

  const openSockets = [];
  let createdCourseId = null;
  let createdRoomId = null;

  try {
    log('============================================================');
    log('  MoTE-2 · Simulación E2E Multi-Estudiante (20 estudiantes) ');
    log('============================================================');
    log(`Target backend: ${opts.baseUrl}`);

    // 1. Autenticar docente
    const teacherAuth = await authenticateTeacher(opts);
    log(`[1/7] Docente autenticado (${teacherAuth.authMode}).`);

    // 2. Crear curso híbrido
    const suffix = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
    const course = await apiRequest(opts.baseUrl, '/api/v1/courses', {
      method: 'POST',
      token: teacherAuth.token,
      body: {
        name: `Ingeniería de Software E2E (${suffix})`,
        code: `E2E-${suffix.slice(-4)}`,
        modality: 'hybrid',
      },
    });
    createdCourseId = String(course._id);
    log(`[2/7] Curso híbrido creado: "${course.name}" (${createdCourseId}).`);

    // 3. Crear sesión con 3 segmentos
    const planResponse = await apiRequest(opts.baseUrl, '/api/v1/session-plans', {
      method: 'POST',
      token: teacherAuth.token,
      body: {
        courseId: createdCourseId,
        roomName: `Sesión E2E Híbrida ${suffix}`,
        segments: [
          {
            order: 0,
            title: 'Introducción y conceptos clave',
            type: 'exposicion',
            plannedDurationMin: 15,
            objective: 'Presentar los fundamentos teóricos y casos de uso.',
            anticipatedDifficulty: false,
          },
          {
            order: 1,
            title: 'Resolución de ejercicios avanzados',
            type: 'evaluacion',
            plannedDurationMin: 20,
            objective: 'Resolver problemas aplicados bajo restricción de tiempo.',
            anticipatedDifficulty: false,
          },
          {
            order: 2,
            title: 'Cierre y síntesis final',
            type: 'discusion',
            plannedDurationMin: 10,
            objective: 'Recapitular hallazgos clave y responder dudas finales.',
            anticipatedDifficulty: false,
          },
        ],
      },
    });

    const room = planResponse.room;
    createdRoomId = String(room._id);
    const roomCode = room.code;
    log(`[3/7] Sala y SessionPlan creados: roomId=${createdRoomId}, PIN=${roomCode}, 3 segmentos.`);

    // 4. Conectar docente + 20 estudiantes (12 aula, 8 distancia)
    const teacherSocket = await connectSocket(opts.baseUrl, 'teacher');
    openSockets.push(teacherSocket);
    await joinRoomAndWait(teacherSocket, {
      roomCode,
      token: teacherAuth.token,
    });

    const modalities = [
      ...Array.from({ length: 12 }, () => 'aula'),
      ...Array.from({ length: 8 }, () => 'distancia'),
    ];

    const students = [];
    for (let i = 0; i < modalities.length; i += 1) {
      const modality = modalities[i];
      const joinInfo = await apiRequest(
        opts.baseUrl,
        `/api/v1/room/${encodeURIComponent(roomCode)}/exists`
      );
      if (!joinInfo || !joinInfo.ok || !joinInfo.token) {
        throw new Error(`Estudiante #${i + 1} no pudo obtener JWT de sala ${roomCode}.`);
      }
      const socket = await connectSocket(opts.baseUrl, `student-${i + 1}-${modality}`);
      openSockets.push(socket);
      await joinRoomAndWait(socket, {
        roomCode,
        token: joinInfo.token,
        modality,
      });
      students.push({
        index: i,
        userId: joinInfo.userId,
        token: joinInfo.token,
        modality,
        socket,
      });
    }

    const aulaStudents = students.filter((s) => s.modality === 'aula');
    const distStudents = students.filter((s) => s.modality === 'distancia');
    log(
      `[4/7] Conectados 1 docente + ${students.length} estudiantes (${aulaStudents.length} en aula, ${distStudents.length} a distancia).`
    );

    // 5. Avanzar los 3 segmentos y enviar respuestas rápidas
    // --- Segmento 0: sin_alertas (1/20 incomprensión = 5%, 1/20 afecto negativo = 5%) ---
    const seg0Changed = waitForEvent(
      teacherSocket,
      'segmentChanged',
      (ev) => ev && ev.currentSegmentIndex === 0
    );
    teacherSocket.emit('startSegment', {
      roomId: createdRoomId,
      roomCode,
      token: teacherAuth.token,
    });
    await seg0Changed;
    await delay(400);

    const seg0PollOpened = waitForEvent(
      students[0].socket,
      'openQuickPoll',
      (ev) => ev && ev.segmentIndex === 0
    );
    teacherSocket.emit('triggerQuickPoll', {
      roomId: createdRoomId,
      roomCode,
      segmentIndex: 0,
      token: teacherAuth.token,
    });
    await seg0PollOpened;

    const seg0Progress = await submitBatchQuickPoll({
      teacherSocket,
      roomId: createdRoomId,
      roomCode,
      segmentIndex: 0,
      submissions: [
        ...aulaStudents.map((student, idx) => ({
          student,
          comprehension: idx === 0 ? 1 : 0, // 1/12 en aula
          affective: 0, // 0/12 en aula
        })),
        ...distStudents.map((student, idx) => ({
          student,
          comprehension: 0, // 0/8 en distancia
          affective: idx === 0 ? 1 : 0, // 1/8 en distancia
        })),
      ],
    });
    log(
      `[5/7] Seg. 1 completado: ${seg0Progress.respondedCount}/20 resp. (inc=${seg0Progress.incomprehensionCount}, af=${seg0Progress.negativeAffectCount}) -> esperado: sin_alertas.`
    );

    // --- Segmento 1: atencion_sugerida (12/20 incomprensión = 60%, 10/20 afecto negativo = 50%) ---
    const seg1Changed = waitForEvent(
      teacherSocket,
      'segmentChanged',
      (ev) => ev && ev.currentSegmentIndex === 1
    );
    teacherSocket.emit('nextSegment', {
      roomId: createdRoomId,
      roomCode,
      token: teacherAuth.token,
    });
    await seg1Changed;
    await delay(400);

    const seg1PollOpened = waitForEvent(
      students[0].socket,
      'openQuickPoll',
      (ev) => ev && ev.segmentIndex === 1
    );
    teacherSocket.emit('triggerQuickPoll', {
      roomId: createdRoomId,
      roomCode,
      segmentIndex: 1,
      token: teacherAuth.token,
    });
    await seg1PollOpened;

    const seg1Progress = await submitBatchQuickPoll({
      teacherSocket,
      roomId: createdRoomId,
      roomCode,
      segmentIndex: 1,
      submissions: [
        ...aulaStudents.map((student, idx) => ({
          student,
          comprehension: idx < 5 ? 1 : 0, // 5/12 = 41.7%
          affective: idx < 4 ? 1 : 0, // 4/12 = 33.3%
        })),
        ...distStudents.map((student, idx) => ({
          student,
          comprehension: idx < 7 ? 1 : 0, // 7/8 = 87.5%
          affective: idx < 6 ? 1 : 0, // 6/8 = 75.0%
        })),
      ],
    });
    log(
      `      Seg. 2 completado: ${seg1Progress.respondedCount}/20 resp. (inc=${seg1Progress.incomprehensionCount}, af=${seg1Progress.negativeAffectCount}) -> esperado: atencion_sugerida.`
    );

    // --- Segmento 2: datos_insuficientes (3/20 respuestas: 2 aula, 1 distancia -> n < 5) ---
    const seg2Changed = waitForEvent(
      teacherSocket,
      'segmentChanged',
      (ev) => ev && ev.currentSegmentIndex === 2
    );
    teacherSocket.emit('nextSegment', {
      roomId: createdRoomId,
      roomCode,
      token: teacherAuth.token,
    });
    await seg2Changed;
    await delay(400);

    const seg2PollOpened = waitForEvent(
      students[0].socket,
      'openQuickPoll',
      (ev) => ev && ev.segmentIndex === 2
    );
    teacherSocket.emit('triggerQuickPoll', {
      roomId: createdRoomId,
      roomCode,
      segmentIndex: 2,
      token: teacherAuth.token,
    });
    await seg2PollOpened;

    const seg2Progress = await submitBatchQuickPoll({
      teacherSocket,
      roomId: createdRoomId,
      roomCode,
      segmentIndex: 2,
      submissions: [
        { student: aulaStudents[0], comprehension: 0, affective: 0 },
        { student: aulaStudents[1], comprehension: 0, affective: 0 },
        { student: distStudents[0], comprehension: 0, affective: 0 },
      ],
    });
    log(
      `      Seg. 3 completado: ${seg2Progress.respondedCount}/20 resp. (2 aula, 1 distancia) -> esperado: datos_insuficientes.`
    );

    // 6. Ejecutar endSession y esperar SessionReport
    const sessionEndedPromise = waitForEvent(
      teacherSocket,
      'sessionEnded',
      (ev) => ev && String(ev.roomId) === createdRoomId && Boolean(ev.report),
      25000
    );
    teacherSocket.emit('endSession', {
      roomId: createdRoomId,
      roomCode,
      token: teacherAuth.token,
    });
    const endedEvent = await sessionEndedPromise;
    assert.equal(endedEvent.reportSaved, true, 'El informe post-sesión debió persistirse en MongoDB.');

    // Verificar lectura vía REST (detalle + listado filtrado por curso)
    const persistedReport = await apiRequest(
      opts.baseUrl,
      `/api/v1/session-reports/room/${encodeURIComponent(createdRoomId)}`,
      { token: teacherAuth.token }
    );
    const listedReports = await apiRequest(
      opts.baseUrl,
      `/api/v1/session-reports?courseId=${encodeURIComponent(createdCourseId)}`,
      { token: teacherAuth.token }
    );

    log('[6/7] endSession ejecutado y SessionReport verificado vía REST.');

    // 7. Aserciones de negocio (Capas 1–4)
    const segments = persistedReport.segmentsAnalysis || [];
    assert.equal(segments.length, 3, 'Se esperaban exactamente 3 segmentos analizados.');

    const getState = (seg) =>
      (seg.analytics && seg.analytics.classification) || seg.classification;

    assert.equal(getState(segments[0]), 'sin_alertas', 'Segmento 1 debe ser sin_alertas');
    assert.equal(
      getState(segments[1]),
      'atencion_sugerida',
      'Segmento 2 debe ser atencion_sugerida'
    );
    assert.equal(
      getState(segments[2]),
      'datos_insuficientes',
      'Segmento 3 debe ser datos_insuficientes'
    );
    assert.equal(
      segments[2].analytics.modalityBreakdown.aula.hiddenForAnonymity,
      true,
      'Segmento 3 aula (n=2) debe quedar oculto por anonimato'
    );
    assert.equal(
      segments[2].analytics.modalityBreakdown.distancia.hiddenForAnonymity,
      true,
      'Segmento 3 distancia (n=1) debe quedar oculto por anonimato'
    );
    assert.equal(
      persistedReport.passedVerification,
      true,
      'passedVerification debe ser true'
    );
    assert.equal(
      listedReports.length,
      1,
      'GET /api/v1/session-reports?courseId=... debe devolver 1 informe'
    );
    assert.equal(
      listedReports[0].overallStatus,
      'atencion_sugerida',
      'Estado general en listado debe ser atencion_sugerida'
    );

    const geminiActive = hasConfiguredGeminiKey();
    if (opts.requireLlm) {
      assert.equal(
        persistedReport.narrativeSource,
        'llm',
        `Se requirió narrativeSource='llm', pero se obtuvo '${persistedReport.narrativeSource}'. Revisa docker compose logs mote-analytics.`
      );
    }

    if (opts.jsonOnly) {
      console.log(JSON.stringify(persistedReport, null, 2));
    } else {
      log('[7/7] Todas las aserciones E2E pasaron correctamente.\n');
      log('--- Resumen de verificación ---');
      log(`Curso:              ${persistedReport.courseName || course.name} (${course.code})`);
      log(`Room ID / PIN:      ${createdRoomId} / ${roomCode}`);
      log(`Sesión #:           ${persistedReport.sessionNumber}`);
      log(`narrativeSource:    ${persistedReport.narrativeSource}`);
      log(`passedVerification: ${persistedReport.passedVerification}`);
      if (geminiActive && persistedReport.narrativeSource === 'llm') {
        log('Capa 4 (Gemini):    CONFIRMADA (narrativeSource = "llm", verificada).');
      } else if (geminiActive && persistedReport.narrativeSource !== 'llm') {
        log(
          'Capa 4 (Gemini):    ADVERTENCIA — GEMINI_API_KEY está configurada pero cayó a "template". Revisa: docker compose logs mote-analytics'
        );
      } else {
        log('Capa 4 (Gemini):    GEMINI_API_KEY no detectada en entorno local (respaldo "template").');
      }
      log('');
      for (const seg of segments) {
        const comp = seg.analytics?.comprehension;
        const aff = seg.analytics?.affective;
        log(
          `  • Seg. ${seg.segmentIndex + 1} "${seg.title}" -> ${getState(seg)} | n=${seg.rawMetrics?.quickResponses?.total ?? 0}/20 | inc post=${comp?.posteriorMeanPct ?? '—'}% (P>${comp?.thresholdPct ?? 25}%=${comp?.probAboveThreshold ?? '—'}) | af post=${aff?.posteriorMeanPct ?? '—'}%`
        );
      }
      log('\n--- Resumen ejecutivo (narrativeText) ---');
      log(persistedReport.narrativeText);
      log('\n--- SessionReport JSON completo ---');
      console.log(JSON.stringify(persistedReport, null, 2));

      if (!opts.cleanup) {
        log(
          `\nURL en frontend Docker: http://localhost/admin/panel/sessionReport/${createdRoomId}`
        );
      }
    }
  } finally {
    for (const sock of openSockets) {
      try {
        sock.disconnect();
      } catch {
        // Ignorar errores al cerrar sockets
      }
    }
    if (opts.cleanup && (createdCourseId || createdRoomId)) {
      try {
        await cleanupSimulatedRecords({ courseId: createdCourseId, roomId: createdRoomId });
        log('Limpieza completada (--cleanup): registros simulados eliminados.');
      } catch (cleanupErr) {
        console.warn('[E2E WARN] Error durante --cleanup:', cleanupErr.message);
      }
    }
  }
}

main().catch((err) => {
  console.error('\n[E2E ERROR]', err && err.stack ? err.stack : err);
  process.exit(1);
});
