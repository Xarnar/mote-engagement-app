# AGENTS.md — Contexto Raíz (`proyecto_mote`)

Monorepo de tesis (**MOTE - Engagement App**, Universidad de Cuenca) para medir el engagement estudiantil en tiempo real (docente + estudiantes).

## Estructura del Monorepo
- `mote-backend/`: API REST (Express 4) + WebSockets (Socket.IO 4) + MongoDB (Mongoose 7). Puerto `3000`.
- `mote-frontend/`: SPA Angular 18 + PrimeNG 17 + Chart.js 4 + `ngx-socket-io`. Puerto `4200` (dev) / `80` (Docker Nginx).
- `docker-compose.yml`: Orquesta `mongodb` (`27017`), `mote-backend` (`3000`) y `mote-frontend` (`80` con Nginx reverse proxy).

## Comandos Rápidos
- Levantar todo con Docker: `docker compose up -d --build` (requiere `.env` en raíz)
- Solo MongoDB local: `docker compose up -d mongodb`
- Backend local: `cd mote-backend && npm run dev` (requiere `mote-backend/dev.env` y MongoDB en `27017`)
- Frontend local: `cd mote-frontend && npm start`
- Tests: `cd mote-backend && npm test` | `cd mote-frontend && npm run test:ci`

## Reglas Globales para Agentes
1. **Secretos y entornos:** Nunca hagas commit de credenciales reales (`dev.env`, `.env`, `prod.env`) ni de `googleClientId` real en `mote-frontend/src/environments/`. Mantén los placeholders en Git.
2. **Contratos compartidos:** Si modificas nombres de eventos Socket.IO, payloads o endpoints REST en `mote-backend`, actualiza en el mismo cambio los servicios e interfaces correspondientes en `mote-frontend`.
3. **Verificación:** Ejecuta `npm test` (backend) y `npm run test:ci` + `npm run build` (frontend) tras cambios relevantes.
4. **Higiene:** No dejes procesos servidores colgados ni modifiques archivos fuera del alcance de tu tarea.
