# AGENTS.md — Frontend (`mote-frontend`)

SPA en **Angular 18 + TypeScript 5.4 + PrimeNG 17 + Chart.js 4 + `ngx-socket-io`**.

## Mapa de Carpetas (`src/app/`)
- `modules/admin/`: Panel docente (`admin.routes.ts`), páginas (`dashboard`, `room-info`, `survey`, `flashquestions`, `comments`, `admin-home`) y gráficos (`components/*-chart/`).
- `modules/student/`: Vista estudiante (`student-routing.module.ts`), páginas (`home`, `my-emotions`, `my-poll`, `my-doubt`, `my-comment`, `my-badge`, `my-success`).
- `modules/auth/`: Login de estudiante por PIN/QR y login docente.
- `services/`: Comunicación HTTP y Socket.IO (`auth.service.ts`, `room.service.ts`, `socket.service.ts`, `data-real-time.service.ts`, `poll.service.ts`, `activity.service.ts`, `token.service.ts`).
- `guards/` & `interceptors/`: Protección de rutas e inyección de headers.
- `src/environments/`: `environment.development.ts` (`localhost:3000`) y `environment.ts` (`https://mote.ucuenca.edu.ec`).

## Comandos
- Servidor dev: `npm start` (`http://localhost:4200`)
- Build producción: `npm run build` (salida en `dist/student-front/browser`, usada por `dockerfile`)
- Tests: `npm test`

## Convenciones y Trampas Conocidas (Evitar / Corregir)
- **Código muerto:** `src/app/demo/` (24 archivos de la plantilla Sakai) y los gráficos hardcodeados en `AdminHomeComponent` no se usan; no construyas sobre ellos.
- **Guards y Auth:** No confíes en `localStorage.getItem('type-user')` para autorización; usa claims decodificados del JWT (`TokenService`) y valida siempre en backend.
- **RxJS / Memoria:** Evita `.subscribe()` huérfanos en constructores de servicios o componentes; usa `takeUntilDestroyed()`, `AsyncPipe` o `toSignal()`.
- **Cookies:** En `TokenService.removeRefreshToken()`, la condición actual está invertida (`if (!this.getRefreshToken())`).
