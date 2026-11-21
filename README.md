# MOTE: Plataforma para Medición de Engagement Estudiantil en Tiempo Real

Proyecto de titulación / tesis de ingeniería de sistemas - **Universidad de Cuenca**.

Sistema fullstack para registrar, cuantificar y visualizar en tiempo real el compromiso estudiantil (*afectivo, cognitivo y conductual*) durante sesiones de clase universitarias, mediante encuestas sincrónicas (Likert), preguntas flash y métricas interactivas vía WebSockets.

---

## 🏗️ Arquitectura del Monorepo

```text
proyecto_mote/
├── mote-backend/                         # API REST (Express.js) y WebSockets (Socket.IO) con MongoDB
│   ├── src/                              # Lógica de controladores, servicios y esquemas
│   ├── scripts/                          # Semillas de inicialización de datos (init-mongo.js, init-data.js)
│   ├── dockerfile                        # Imagen de producción Node.js
│   └── package.json
├── mote-frontend/                        # Aplicación SPA en Angular 18 con PrimeNG y Chart.js
│   ├── src/                              # Vistas de Docente (Admin) y Estudiante (Student)
│   ├── nginx/                            # Configuración de Nginx como Reverse Proxy
│   ├── dockerfile                        # Multi-stage build (Node build + Nginx Alpine)
│   └── package.json
├── docker-compose.yml                    # Orquestador unificado de servicios (Mongo + Back + Front)
├── .env.example                          # Plantilla global de variables de entorno
├── INFORME_AUDITORIA_PROYECTO_MOTE.md     # Informe exhaustivo de auditoría y análisis técnico
└── README.md                             # Este archivo
```

---

## 🚀 Despliegue Rápido con Docker (Recomendado)

Todo el stack tecnológico se encuentra orquestado para encender con un solo comando:

```bash
docker compose up -d --build
```

Esto levantará automáticamente 3 servicios conectados en una red interna privada:
* **Frontend:** `http://localhost:80` (o `http://localhost/`)
* **Backend REST & Sockets:** `http://localhost:3000`
* **MongoDB:** `localhost:27017` (con persistencia en volumen `mongo-data`)

Para detener todos los servicios:
```bash
docker compose down
```

---

## 💻 Desarrollo Local (Sin Docker para Back y Front)

### 1. Requisitos Previos
* Node.js v18 o superior instalado.
* MongoDB corriendo en `localhost:27017` (puedes levantar solo la base de datos con `docker compose up -d mongodb`).

### 2. Configurar Entorno
Asegúrate de tener el archivo `dev.env` dentro de `mote-backend/`:
```bash
cp mote-backend/.env.example mote-backend/dev.env
```

### 3. Ejecutar Backend
```bash
cd mote-backend
npm install
npm run seed:init    # Carga las encuestas y preguntas de prueba iniciales
npm run start        # Inicia el backend en http://localhost:3000
```

### 4. Ejecutar Frontend
En otra terminal:
```bash
cd mote-frontend
npm install
npm start            # Inicia Angular dev server en http://localhost:4200
```

---

## 🧪 Cómo Probar el Flujo

1. **Docente:** Abre `http://localhost:4200/admin` (o puerto 80 con Docker), haz clic en **Crear Sala** e ingresa al **Dashboard**.
2. **Estudiante:** Abre una ventana de incógnito en `http://localhost:4200/auth/login`, introduce el código PIN de la sala y envía reacciones, emociones o respuestas.
3. Observa cómo el panel del docente se actualiza en vivo mediante WebSockets.

---

## 📜 Historial de Repositorios Originales
Este monorepo consolida los dos repositorios previos:
* Backend original: `https://github.com/felipe-mendieta/mote-backend.git`
* Frontend original: `https://github.com/felipe-mendieta/mote-frontend.git`
