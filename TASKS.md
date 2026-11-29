# TASKS.md — Backlog Técnico (`proyecto_mote`)

Checklist compartido entre agentes. Marca `[x]` al completar una tarea y agrega solo el hash del commit o una nota breve si hace falta.

## Completado
- [x] **INF-01:** Unificar backend y frontend en monorepo Git (`main`) con `.gitignore` global y `.env.example` sin secretos.
- [x] **INF-02:** Crear `docker-compose.yml` unificado en la raíz (`mongodb`, `mote-backend`, `mote-frontend`).
- [x] **DOC-01:** Auditoría técnica inicial en `INFORME_AUDITORIA_PROYECTO_MOTE.md`.

## Urgente (Seguridad y Crashes)
- [x] **M-01:** Blindar `POST /api/v1/auth/login` validando el token de Google en backend con `google-auth-library` (eliminar aceptación ciega de `req.body.rol`).
- [x] **M-02:** Crear middleware JWT y proteger rutas REST (`/users`, `/polls`, `/questions`, `/room`, `/recordActivities`); agregar `validatorHandler` faltante en `/room` y corregir `'params'` en `poll.router.js`.
- [x] **M-03:** Corregir crashes en backend: importar `RoomService` en `poll.event.controller.js`, mover middlewares de error después de `routerApi(app)` en `app.js`, corregir `GET /:roomCode` y `PATCH` duplicado en `room.router.js`.

## Alta Prioridad (Concurrencia y Estabilidad)
- [x] **M-04:** Eliminar estado global en memoria (`totalResponses`, `usersByActivity`, `previousEmotionUser`, `currentPoll`) migrando a consultas atómicas en MongoDB segmentadas por `roomId` y mapear Likert por ID/tipo de pregunta en lugar de índice fijo.
- [x] **M-05:** Refactorizar `inactive-time.service.js` para evitar `throw` no capturado en `setInterval` y timers huérfanos no persistentes.
- [x] **M-10:** Corregir bugs de flujos en tiempo real: usar `user._id` del JWT en `joinRoom` cuando `userId` llegue vacío, emitir el documento guardado con `_id` en `saveActivityComment` para que `markAsDone` persista en MongoDB, agregar botón/flujo `closePoll` (o limpiar `pollSaved` por `pollId`) para permitir múltiples encuestas seguidas, y corregir color (`#fffec8`) + notificación visible de Flash Questions al estudiante.

## Media Prioridad (Higiene y Frontend)
- [x] **M-06:** Evitar creación de usuarios fantasma en `GET /room/:roomCode/exists` al recargar página.
- [x] **M-07:** Corregir typo `emun` -> `enum` en `user.entity.js`, unificar roles (`ADMIN_ROLE`/`USER_ROLE`), corregir `isAdmin()` si `user` es `null`, eliminar `bcryptjs` duplicado y respetar `NODE_ENV` en `config.js`.
- [x] **M-08:** Limpiar frontend: eliminar `src/app/demo/`, gráficos dummy de `AdminHomeComponent`, corregir `removeRefreshToken()` en `TokenService`, validar JWT en guards y evitar fugas de suscripciones RxJS.

## Deseable
- [x] **M-09:** Añadir suite mínima de tests de integración/unitarios en backend y frontend.

## Cierre y Producción (Hallazgos de Revisión Final)
- [x] **M-11:** Cerrar seguridad residual: proteger `/dashboard-*` y `/poll-responses` con `verifyJWT` (`ADMIN_ROLE` en `/clearIntervals`), validar `ADMIN_ROLE` en eventos Socket.IO de docente (`sendPoll`, `closePoll`, `sendFlashQuestion`, `markAsDone`), usar `userId` del JWT en `saveActivity*`, alinear `patchRoom()` (`{ name }`) y limpiar `currentFlashQuestion`.
- [ ] **M-12:** Preparar Docker y producción para Linux: actualizar `mote-backend/dockerfile` a `node:22-alpine` (sin doble `npm install`), corregir `Dockerfile` en `docker-compose.yml`, añadir `.dockerignore` y `node:22-alpine` en `mote-frontend`, usar rutas relativas en `environment.ts` (`/api/v1`, `''`, `window.location.host`) y asegurar compilación en clon limpio, corregir `configCors.js`, `config.js` (`NODE_ENV=production`) y añadir `healthcheck` de MongoDB en `docker-compose.yml`.
