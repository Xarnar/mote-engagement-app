# Informe de Auditoría y Evaluación Técnica del Proyecto MOTE (Engagement App)

**Proyecto:** Medición de Engagement en Tiempo Real  
**Contexto:** Proyecto de Titulación / Tesis - Universidad de Cuenca  
**Fecha:** Noviembre 2026  
**Autor de la Auditoría:** Asistente de Ingeniería de Software (Antigravity AI)  

---

## 1. Resumen Ejecutivo

El presente informe detalla la evaluación técnica, arquitectónica y de seguridad del proyecto **MOTE (Engagement App)**. La plataforma está concebida para la captura, medición y visualización en tiempo real del compromiso (engagement cognitivo, emocional y conductual) de los estudiantes durante sesiones de clase universitarias.

### Veredicto General
El proyecto posee una **base funcional y visual valiosa** con respecto al diseño de interfaces, selección de tecnologías modernas en frontend (Angular 18, PrimeNG, Chart.js) y modelado pedagógico (dimensiones de Likert y emociones). No obstante, el backend presenta **vulnerabilidades críticas de seguridad, bugs de ejecución que provocan caídas del servidor (*crashes*) y concurrencia mal manejada** (estados globales en memoria RAM compartidos entre todas las salas).

**Recomendación:** **No se recomienda desechar el proyecto ni reescribirlo desde cero.** La estrategia más eficiente y profesional es una **refactorización quirúrgica asistida por IA**, conservando la interfaz gráfica y los contratos de datos, pero reconstruyendo los módulos de autenticación, estabilizando los WebSockets y saneando la persistencia en base de datos.

---

## 2. Herramientas y Stack Tecnológico

El repositorio se divide en dos componentes desacoplados: `mote-backend` y `mote-frontend`.

```mermaid
flowchart LR
    subgraph Frontend ["mote-frontend (Angular 18)"]
        UI[PrimeNG 17 / PrimeFlex / PrimeIcons]
        Charts[Chart.js / ngx-socket-io]
        Store[Angular Signals / RxJS]
    end

    subgraph Backend ["mote-backend (Node.js + Express)"]
        API[Express REST API]
        Socket[Socket.IO Server]
        Auth[Passport.js / JWT / Joi]
    end

    subgraph Database ["Persistencia e Infra"]
        Mongo[(MongoDB)]
        Docker[Docker / Docker Compose / Nginx]
    end

    UI --> API
    Charts <--> Socket
    API --> Mongo
    Socket --> Mongo
```

### 2.1. Backend (`mote-backend`)
* **Entorno de Ejecución:** [Node.js](https://nodejs.org/) (v18.16.0).
* **Framework Web:** [Express.js](https://expressjs.com/) (v4.18.2).
* **Base de Datos & ODM:** [MongoDB](https://www.mongodb.com/) gestionado mediante [Mongoose](https://mongoosejs.com/) (v7.5.1).
* **Comunicación en Tiempo Real:** [Socket.IO](https://socket.io/) (v4.7.2).
* **Autenticación & Autorización:** 
  * JSON Web Tokens ([jsonwebtoken](https://github.com/auth0/node-jsonwebtoken) v9.0.2).
  * [Passport.js](https://www.passportjs.org/) (v0.6.0) con estrategias `passport-google-oauth20` y `passport-local`.
  * Hashing criptográfico: coexistencia de `bcrypt` (v5.1.1) y `bcryptjs` (v2.4.3).
* **Validación de Esquemas:** [Joi](https://joi.dev/) (v17.10.1) y `joi-objectid` (v4.0.2).
* **Manejo de Errores HTTP:** `@hapi/boom` (v10.0.1).
* **Utilidades:** [Moment.js](https://momentjs.com/) (v2.30.1) y `short-unique-id` (v5.0.3).
* **Contenerización:** Dockerfile y `docker-compose.yml` para el aprovisionamiento del contenedor local de MongoDB.

### 2.2. Frontend (`mote-frontend`)
* **Framework SPA:** [Angular](https://angular.dev/) 18 (`@angular/core` ^18.0.5) con TypeScript (~5.4.5).
* **Librería de Componentes:** [PrimeNG](https://primeng.org/) (v17.18.2), [PrimeFlex](https://primeflex.org/) (v3.3.1) y [PrimeIcons](https://github.com/primefaces/primeicons) (v7.0.0), adaptados del template *Sakai*.
* **Visualización de Datos:** [Chart.js](https://www.chartjs.org/) (^4.4.0) integrado con `primeng/chart`.
* **Cliente WebSocket:** `ngx-socket-io` (^4.7.0).
* **Componentes Auxiliares:** `ng-qrcode` (^18.0.0) para generación de códigos QR de salas, `quill` (^2.0.2) para entradas enriquecidas, `typescript-cookie` y `jwt-decode`.
* **Servidor Web en Producción:** Multi-stage build con Docker y servidor [Nginx Alpine](https://nginx.org/).

---

## 3. Flujo de Trabajo del Sistema (Workflow)

El ciclo de interacción contempla dos actores principales (Docente y Estudiantes) comunicados síncronamente:

```mermaid
sequenceDiagram
    autonumber
    actor D as Docente (Admin)
    actor E as Estudiante
    participant FE as Frontend (Angular)
    participant BE as Backend (Express + Sockets)
    participant DB as MongoDB

    Note over D,FE: 1. Inicio y Apertura de Clase
    D->>FE: Inicia sesión (Google Auth)
    D->>FE: Crea una nueva sala de clase
    FE->>BE: POST /api/v1/room (nombre de la sala)
    BE->>DB: Registra Sala (Room) y genera código único (ej: 'V5pv')
    BE->>DB: Inicializa documentos en DashboardActivity, DashboardEmotions, DashboardPollResponse
    FE-->>D: Proyecta en pantalla el Código PIN y Código QR

    Note over E,BE: 2. Ingreso del Estudiante
    E->>FE: Escanea QR o ingresa a /auth/login con PIN
    FE->>BE: GET /api/v1/room/:roomCode/exists
    BE->>DB: Valida sala, crea registro de usuario y emite JWT efímero
    E->>BE: Socket Event: 'joinRoom' { roomCode, token, userId }
    BE-->>E: Asigna socket a la sala e inicializa temporizador de inactividad

    Note over E,D: 3. Interacción Dinámica en Clase
    E->>FE: Presiona botón de feedback ("Me encanta", "Tengo sueño", "Duda", etc.)
    FE->>BE: Socket Event: 'saveActivity' / 'saveActivityComment'
    BE->>DB: Registra el evento en la colección RecordActivity
    BE->>D: Socket Broadcast a sala '${roomCode}_AD': 'dashboardActivity' / 'dashboardEmotions'
    D-->>D: Gráficos de barras y líneas se actualizan en vivo en el Dashboard

    Note over D,E: 4. Evaluación Sincrónica (Encuestas y Flash Questions)
    D->>BE: Socket Event: 'sendPoll' / 'sendFlashQuestion'
    BE->>E: Socket Broadcast a estudiantes: 'putPolls' / 'putFlashQuestionsAdmin'
    E->>FE: Visualiza y responde la encuesta (escala Likert) o pregunta flash
    FE->>BE: Socket Event: 'savePollResponses' / 'saveActivityFlashAnswer'
    BE->>DB: Almacena respuestas agregadas y recalcula métricas
    BE->>D: Actualiza gráficos de engagement (cognitivo, afectivo, conductual)
```

---

## 4. Diagnóstico Detallado de Hallazgos y Deuda Técnica

### 4.1. Vulnerabilidades Críticas de Seguridad
1. **Bypass Completo de Autenticación de Administrador (`auth.router.js`):**
   * *Descripción:* El endpoint `POST /api/v1/auth/login` recibe `{ email, rol: 'admin', name, ... }` sin validar criptográficamente la firma del idToken con los servidores de Google. Si el cliente envía `rol: 'admin'`, el servidor le otorga inmediatamente permisos y un JWT de administrador.
   * *Riesgo:* Cualquier usuario con herramientas como Postman o cURL puede otorgarse privilegios de docente/administrador conociendo únicamente una dirección de correo.
2. **Exposición Total de la API REST:**
   * *Descripción:* Los routers `/api/v1/users`, `/api/v1/polls`, `/api/v1/room` carecen de middlewares de verificación de tokens JWT.
   * *Riesgo:* Cualquier persona puede ejecutar operaciones `GET`, `POST`, `PUT` y `DELETE` directamente contra la base de datos sin restricciones.
3. **Autorización Frágil en Frontend basada en `localStorage`:**
   * *Descripción:* Los *Guards* de Angular verifican el rol leyendo `localStorage.getItem('type-user')`. Un usuario común puede abrir la consola del navegador y alterar este valor para acceder a pantallas administrativas.

### 4.2. Bugs de Ejecución en Tiempo de Ejecución (Crashes)
1. **Referencia Rota en `poll.event.controller.js`:**
   * *Descripción:* En la función `savePollResponses`, se ejecuta `const room = await roomService.getById(roomId);`, pero `roomService` **nunca fue importado ni instanciado** en el archivo.
   * *Impacto:* Cada vez que un estudiante intenta enviar una encuesta respondida, el backend lanza un `ReferenceError: roomService is not defined` y la respuesta falla.
2. **Middlewares de Error Fuera de Secuencia en `app.js`:**
   * *Descripción:* En Express, los middlewares de error deben montarse **después** de los enrutadores. En el código actual, `logErrors`, `boomErrorHandler` y `errorHandler` se registran **antes** de `routerApi(app)`.
   * *Impacto:* Ningún error generado en las rutas es procesado por estos middlewares.
3. **Excepciones no Controladas dentro de `setInterval` en `inactive-time.service.js`:**
   * *Descripción:* Si una consulta a MongoDB falla dentro del callback del intervalo, el código ejecuta `throw new Error(...)`.
   * *Impacto:* En Node.js, una excepción no capturada dentro de un temporizador asíncrono detiene de inmediato el proceso del servidor (*uncaught exception crash*).
4. **Almacenamiento No Persistente de Identificadores de Temporizador:**
   * *Descripción:* Se intenta guardar en MongoDB el identificador de `setInterval` convertido a número (`Number(this.interval)`). En Node.js, los timers son objetos de memoria y no enteros recuperables tras un reinicio.

### 4.3. Problemas de Concurrencia y Estado Global en Memoria
1. **Variables Globales Compartidas entre Salas:**
   * *`totalResponses = 0`* en `poll.event.controller.js`: Si dos salas distintas responden encuestas al mismo tiempo, el contador global se mezcla entre ambas.
   * *`usersByActivity = new Map(...)`* en `dashboard-activity.service.js`: Es un mapa estático global para toda la aplicación. Al ejecutarse el intervalo de limpieza de una sala, resetea las interacciones de todas las demás clases activas.
   * *`previousEmotionUser = {}`* en `dashboard-emotions.service.js`: Se pierde completamente si el proceso de Node.js se reinicia y no escala si se ejecutan múltiples instancias del servidor.

### 4.4. Buenas Prácticas y Calidad de Código
1. **Creación Masiva e Incontrolada de Usuarios Fantasma:**
   * Cada vez que se consulta `GET /:roomCode/exists`, el backend ejecuta `userService.create({ rol: 'USER_ROLE' })`. Si un alumno recarga la página o entra y sale, genera decenas de registros huérfanos en la colección de usuarios.
2. **Typo en Esquema Mongoose (`user.entity.js`):**
   * Configurado como `emun: ['ADMIN_ROLE', 'USER_ROLE']` (con letra *m* en lugar de *n*). Mongoose descarta la propiedad y no efectúa ninguna validación de roles en base de datos.
3. **Código Muerto en Frontend (`src/app/demo`):**
   * El proyecto mantiene 24 componentes y modelos de demostración heredados de la plantilla PrimeNG Sakai (tienda virtual, tarjetas kanban, clientes demo) que nunca se usan en el producto real.
4. **Dependencias Duplicadas y Obsoletas:**
   * Se tienen instalados simultáneamente `bcrypt` y `bcryptjs`.
   * Se utiliza `moment.js` (librería discontinuada para nuevos desarrollos, recomendándose migraciones a Day.js o date-fns).

---

## 5. Matriz de Mejoras, Complejidad y Estimación Temporal

A continuación se presenta el plan de acción sugerido para sanear la plataforma:

| ID | Tarea de Mejora | Nivel de Complejidad | Tiempo Estimado | Prioridad |
| :---: | :--- | :---: | :---: | :---: |
| **M-01** | **Blindaje de Autenticación con Google:**<br>Implementar `google-auth-library` en backend para verificar criptográficamente los tokens de Google antes de generar la sesión del docente. | Media | 4 - 5 h | **Urgente** |
| **M-02** | **Protección de Rutas REST con Middleware JWT:**<br>Crear middleware de autenticación y aplicarlo a los endpoints sensibles (`/users`, `/polls`, `/room`). | Baja | 2 - 3 h | **Urgente** |
| **M-03** | **Corrección de Bugs Críticos de Runtime:**<br>Reordenar middlewares de error en `app.js` e importar `roomService` en `poll.event.controller.js`. | Baja | 1 - 2 h | **Urgente** |
| **M-04** | **Eliminación de Estado Global en Memoria:**<br>Migrar contadores y seguimiento de usuarios activos a consultas atómicas en MongoDB (`$inc`, `$addToSet`) filtradas por `roomId`. | Media | 5 - 6 h | **Alta** |
| **M-05** | **Reingeniería del Servicio de Inactividad:**<br>Sustituir los `setInterval` masivos en Node por una verificación bajo demanda basada en marcas de tiempo (`lastActivityDate`) o un worker centralizado. | Media | 4 - 5 h | **Alta** |
| **M-06** | **Corrección de Creación de Usuarios Estudiantes:**<br>Evitar la inserción descontrolada de usuarios en `room.router.js`; utilizar sesiones efímeras basadas en el identificador de socket o IDs únicos temporales. | Baja | 2 - 3 h | **Media** |
| **M-07** | **Corrección de Esquemas y Limpieza de Dependencias:**<br>Corregir `emun` a `enum` en Mongoose, unificar roles (`ADMIN_ROLE` vs `admin`) y remover `bcryptjs` redundante. | Baja | 1 h | **Media** |
| **M-08** | **Depuración del Frontend (Limpieza de Código Muerto):**<br>Eliminar la carpeta `src/app/demo` y recursos estáticos no utilizados del template Sakai. | Baja | 1 h | **Media** |
| **M-09** | **Pruebas Automatizadas Básicas:**<br>Implementar pruebas de integración mínimas (con Jest o Mocha/Supertest) para autenticación, creación de salas y cálculo de encuestas Likert. | Media / Alta | 8 - 10 h | **Deseable** |

* **Tiempo Estimado Total para Estabilización Completa:** **28 a 35 horas de desarrollo** (~1 semana laboral).

---

## 6. Dictamen Técnico: ¿Rehacer desde cero o Refactorizar con IA?

### ¿Es correcto el código como está?
**No.** Si este sistema se somete a una prueba de carga en un aula real con más de una sala en simultáneo, o si un evaluador técnico audita la seguridad, el sistema fallará:
1. Las respuestas de encuestas no se emitirán correctamente debido a referencias no importadas.
2. Los conteos entre distintas salas de clase se mezclarán por el uso de variables globales en memoria.
3. Cualquiera puede vulnerar la autenticación de docente modificando un JSON en el cliente.

### ¿Vale la pena rehacerlo completamente desde cero?
**No es aconsejable.** Tirar todo a la basura significaría desechar meses de trabajo previo que sí tienen valor:
* **El Frontend ya resuelve la experiencia de usuario:** Los componentes en Angular 18, la reactividad de gráficas con Chart.js, los tableros de control del docente y las interfaces móviles para estudiantes están operativas visualmente. Reconstruir esto desde una hoja en blanco tomaría semanas de maquetación y pruebas de UI.
* **El modelo conceptual ya está validado:** Las dimensiones pedagógicas de engagement (afectiva, conductual y cognitiva) y los eventos de Socket.IO ya están acordados.

### Estrategia Recomendada: Refactorización Focalizada Asistida por IA
1. **Mantener el Frontend:** Conservar los componentes visuales existentes, retirando únicamente el código muerto (`src/app/demo`) y puliendo la gestión de suscripciones para evitar fugas de memoria.
2. **Reconstruir la Capa de Lógica del Backend:** Aprovechando herramientas de IA, el backend puede sanearse en **menos de 3 días**:
   * Escribir un middleware limpio de autenticación con Google Auth y JWT.
   * Corregir los 4 archivos de eventos de Socket.IO para que no dependan de memoria RAM sino de MongoDB.
   * Corregir el orden de middlewares en Express y los typos de Mongoose.

Esta aproximación permite presentar una tesis con una **arquitectura sólida, segura y escalable**, ahorrando semanas de esfuerzo redundante y garantizando un funcionamiento impecable en las demostraciones prácticas.
