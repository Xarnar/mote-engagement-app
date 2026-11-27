# AGENTS.md — Backend (`mote-backend`)

API REST y servidor Socket.IO en **Node.js + Express 4 + Mongoose 7 + Socket.IO 4**.

## Mapa de Carpetas (`src/`)
- `index.js` / `app.js`: Punto de entrada HTTP + Socket.IO y configuración de Express. (`src/models/server.js` es código muerto, no se usa).
- `config/`: Variables de entorno (`config.js` carga `dev.env` por defecto), CORS y sesión Google.
- `database/entities/`: Esquemas Mongoose (`User`, `Room`, `Poll`, `Question`, `RecordActivity`, `PollResponse`, `DashboardActivity`, `DashboardEmotions`, `DashboardPollResponse`, `InactiveTime`).
- `routes/`: Routers Express bajo `/api/v1` (`auth`, `room`, `users`, `polls`, `questions`, `recordActivities`, `dashboard-*`).
- `services/`: Lógica de negocio y consultas Mongoose.
- `socketio/`: Controladores de eventos (`controller.js`, `room.event.controller.js`, `poll.event.controller.js`, `flashquestion.event.controller.js`, `record-activity.event.controller.js`).
- `dtos/` & `middlewares/`: Validación con Joi (`validator.handler.js`), errores con `@hapi/boom` (`error.handler.js`).

## Comandos
- Desarrollo: `npm run dev` | Producción: `npm start`
- Semilla inicial (encuestas/preguntas): `npm run seed:init`
- Linter: `npm run lint`

## Convenciones y Trampas Conocidas (Evitar / Corregir)
- **Orden en `app.js`:** Los middlewares de error (`logErrors`, `boomErrorHandler`, `errorHandler`) deben ir **después** de `routerApi(app)`.
- **Sin estado global por sala:** Evita variables en memoria compartidas entre salas (`totalResponses`, `usersByActivity`, `previousEmotionUser`, `currentPoll`). Persiste y segmenta siempre por `roomId` en MongoDB.
- **Timers seguros:** Nunca hagas `throw` sin capturar dentro de `setInterval` (tumba el proceso Node).
- **Roles consistentes:** Unifica `'ADMIN_ROLE'` / `'USER_ROLE'` (y corrige `emun` -> `enum` en `user.entity.js`).
- **Seguridad:** Valida tokens de Google en backend (`google-auth-library`) y protege rutas REST con middleware JWT + `validatorHandler(schema, 'params' | 'body')`.
