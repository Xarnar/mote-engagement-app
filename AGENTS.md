# AGENTS.md — Contexto Raíz (`proyecto_mote`)

Monorepo de tesis (**MOTE - Engagement App**, Universidad de Cuenca) para medir el engagement estudiantil en tiempo real (docente + estudiantes).

## Estructura del Monorepo
- `mote-backend/`: API REST (Express) + WebSockets (Socket.IO) + MongoDB (Mongoose). Puerto `3000`.
- `mote-frontend/`: SPA Angular 18 + PrimeNG + Chart.js + `ngx-socket-io`. Puerto `4200` (dev) / `80` (Docker Nginx).
- `docker-compose.yml`: Orquesta `mongodb` (`27017`), `mote-backend` (`3000`) y `mote-frontend` (`80`).
- `TASKS.md`: Backlog compacto de tareas pendientes y estado actual.
- `INFORME_AUDITORIA_PROYECTO_MOTE.md`: Auditoría detallada (leer solo las secciones relevantes a tu tarea).

## Comandos Rápidos
- Levantar todo con Docker: `docker compose up -d --build`
- Solo MongoDB local: `docker compose up -d mongodb`
- Backend local: `cd mote-backend && npm run dev` (requiere `mote-backend/dev.env` y MongoDB en `27017`)
- Frontend local: `cd mote-frontend && npm start`

## Reglas Globales para Agentes
1. **Contexto y estado:** Lee `TASKS.md` al iniciar y actualiza únicamente la línea de la tarea que tomes o completes. No agregues diarios narrativos a este archivo.
2. **Secretos:** Nunca escribas ni hagas commit de credenciales reales (Google OAuth, JWT keys) en `.env.example`, `docker-compose.yml` o código fuente. Usa `dev.env` / `.env` locales (ignorados en `.gitignore`).
3. **Contratos compartidos:** Si modificas nombres de eventos Socket.IO, payloads o endpoints REST en `mote-backend`, actualiza en el mismo cambio los servicios e interfaces correspondientes en `mote-frontend`.
4. **Higiene:** No dejes procesos servidores colgados ni modifiques archivos fuera del alcance de tu tarea.
