# AGENTS.md — Backend (`mote-backend`)

API REST y servidor Socket.IO en **Node.js 22 + Express 4 + Mongoose 7 + Socket.IO 4**.

## Mapa de Carpetas (`src/`)
- `index.js` / `app.js`: Punto de entrada HTTP + Socket.IO y configuración de Express (middlewares de error montados después de `routerApi(app)`).
- `config/`: `config.js` (usa `NODE_ENV`: `dev.env` / `prod.env`, `isProd` para `'production'`/`'prod'`), `configCors.js` (permite `localhost` y orígenes de producción).
- `database/`: `connection.js` (conexión con reintentos a MongoDB) y `entities/` (esquemas Mongoose: `User`, `Room`, `Poll`, `Question`, `RecordActivity`, `PollResponse`, `DashboardActivity`, `DashboardEmotions`, `DashboardPollResponse`, `InactiveTime`).
- `routes/`: Routers Express bajo `/api/v1` (`auth`, `room`, `users`, `polls`, `questions`, `recordActivities`, `dashboard-*`, `poll-responses`).
- `services/`: Lógica de negocio y consultas atómicas a MongoDB segmentadas por `roomId`.
- `socketio/`: Controladores de eventos (`controller.js`, `room.event.controller.js`, `poll.event.controller.js`, `flashquestion.event.controller.js`, `record-activity.event.controller.js`) y `registries/`.
- `helpers/` & `middlewares/`: `generate-jwt.helper.js`, `socket-auth.helper.js` (`requireAdminSocket`, `requireAuthenticatedSocketUser`), `auth.handler.js` (`verifyJWT`, `checkRole`), `validator.handler.js` (Joi), `error.handler.js` (`@hapi/boom`).

## Comandos
- Desarrollo: `npm run dev` | Producción: `npm start`
- Semilla inicial: `npm run seed:init` | Tests: `npm test` | Linter: `npm run lint`

## Convenciones de Arquitectura
- **Autenticación y RBAC:** `POST /api/v1/auth/login` valida el `idToken` con `google-auth-library`. Usa `verifyJWT` + `checkRole` en rutas REST protegidas y `requireAdminSocket` / `requireAuthenticatedSocketUser` en Socket.IO (nunca confíes en `userId` o `rol` enviados por el cliente).
- **Estado por sala:** Toda métrica o estado en tiempo real debe persistirse y segmentarse por `roomId` en MongoDB (sin estado global compartido entre salas).
- **Roles:** Usa `'ADMIN_ROLE'` y `'USER_ROLE'` de forma consistente.
- **Timers:** No lances excepciones no capturadas dentro de `setInterval`.
