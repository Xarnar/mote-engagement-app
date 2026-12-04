# AGENTS.md — Frontend (`mote-frontend`)

SPA en **Angular 18 + TypeScript 5.4 + PrimeNG 17 + Chart.js 4 + `ngx-socket-io`**.

## Mapa de Carpetas (`src/app/`)
- `modules/admin/`: Panel docente (`admin.routes.ts`), páginas (`dashboard`, `room-info`, `survey`, `flashquestions`, `comments`, `admin-home`) y gráficos (`components/*-chart/`).
- `modules/student/`: Vista estudiante (`student-routing.module.ts`), páginas (`home`, `my-emotions`, `my-poll`, `my-doubt`, `my-comment`, `my-badge`, `my-success`).
- `modules/auth/`: Login de estudiante por PIN/QR y login docente con Google.
- `services/`: Comunicación HTTP y Socket.IO (`auth.service.ts`, `room.service.ts`, `socket.service.ts`, `data-real-time.service.ts`, `poll.service.ts`, `flashquestions.service.ts`, `activity.service.ts`, `token.service.ts`).
- `guards/` & `interceptors/`: Protección de rutas basada en JWT (`TokenService`) e inyección automática de `Authorization: Bearer` (`token.interceptor.ts`).
- `src/environments/`: `environment.development.ts` (`localhost:3000`) y `environment.ts` (rutas relativas `/api/v1` y `''` para operar detrás de Nginx en Docker/producción).

## Comandos
- Servidor dev: `npm start` (`http://localhost:4200`)
- Build producción: `npm run build` (salida en `dist/student-front/browser`, usada por `Dockerfile`)
- Tests: `npm run test:ci` (headless) | `npm test` (interactivo)

## Convenciones de Arquitectura
- **Auth y Guards:** Los guards validan el rol decodificando el JWT desde `TokenService.decodeToken()`, no desde `localStorage`.
- **RxJS / Signals:** Evita suscripciones `.subscribe()` sin limpieza; usa `takeUntilDestroyed()`, `AsyncPipe` o `toSignal()`.
- **Entornos en Git:** Mantén el placeholder `YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com` en los commits de `src/environments/`.
