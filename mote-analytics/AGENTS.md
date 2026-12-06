# AGENTS.md — Microservicio Analítico (`mote-analytics`)

Servicio HTTP interno en **Python 3.12 + FastAPI + SciPy/NumPy + `httpx`** que implementa el módulo de ciencia de datos de **MoTE-2** (4 capas) para informes post-sesión y el estudio de simulación Monte Carlo.

## Mapa de Carpetas
- `app/main.py`: Aplicación FastAPI (`create_app`), endpoints `GET /health` y `POST /api/v1/analyze-session`, y orquestación `analyze_session_pipeline`.
- `app/config.py`: Lectura inmutable de variables de entorno (`Settings` / `load_settings`) y detección de claves placeholder.
- `app/schemas.py`: Esquemas Pydantic v2 (`AnalyzeSessionRequest`, `AnalyzeSessionResponse`, `HealthResponse`) alineados exactamente con `mote-backend/src/services/session-report.service.js`.
- `app/bayesian.py` (**Capa 1**): Previa uniforme $\text{Beta}(1, 1)$ en primera sesión o previa empírica escalada a peso efectivo $M=20$ (`build_empirical_prior`), posterior $\text{Beta}(\alpha_0+k, \beta_0+n-k)$ con `scipy.stats.beta` (media, IC 95 %, $P(p > \tau \mid \text{datos})$), intervalo de Wilson 95 % (`wilson_interval`) y anonimato híbrido (`apply_hybrid_anonymity`, ocultando porcentajes y conteos de `aula`/`distancia` cuando $n < 5$ con `hiddenForAnonymity: true`).
- `app/classifier.py` (**Capa 2**): Regla de decisión exacta: `'datos_insuficientes'` ($n < 5$), `'atencion_sugerida'` ($P(p > \tau) \ge 0.70$ en `comprehension` o `affective`), o `'sin_alertas'`.
- `app/suggestions.py` (**Capa 3**): Catálogo determinista de lista cerrada (5 reglas de la Sección 4.1 de `MoTE2_modulo_ciencia_de_datos_v2.docx`).
- `app/narrative.py` (**Capa 4**): Serialización estrictamente anónima (`build_llm_anonymous_payload`), cliente Gemini `gemini-3.5-flash-lite` vía `httpx` (`temperature=0.2`, timeout `10s`), verificador numérico estricto (`verify_narrative_numbers`, tolerancia $\pm 0.5$ pp) y respaldo automático con plantilla determinista (`narrativeSource: "template"`, `passedVerification: true`).
- `simulation/run_simulation.py`: Estudio Monte Carlo factorial de 432 escenarios (Sección 7.1), comparando Beta-Binomial bayesiano, proporción cruda e intervalo de Wilson; exporta CSV y JSON en `simulation/results/`.
- `tests/`: Suite `pytest` cubriendo las 4 capas, privacidad del payload LLM, rechazo de cifras inventadas, contrato con `mote-backend` y simulación.

## Comandos
- Instalar dependencias (entorno local): `python -m venv .venv && .venv/Scripts/python -m pip install -r requirements.txt`
- Ejecutar API local: `uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload`
- Ejecutar tests: `pytest -v`
- Ejecutar simulación Monte Carlo: `python -m simulation.run_simulation --replications 10000 --seed 42`

## Variables de Entorno
- `LLM_PROVIDER`: `gemini` (default) o `template` (desactiva llamadas externas).
- `GEMINI_API_KEY`: clave de Google Gemini API (nunca hacer commit de claves reales; si está vacía o es placeholder se usa plantilla determinista).
- `GEMINI_MODEL`: modelo Gemini (default `gemini-3.5-flash-lite`).
- `LLM_TEMPERATURE`: default `0.2`.
- `LLM_TIMEOUT_SECONDS`: default `10` (debe mantenerse menor al timeout de `15000 ms` en `mote-backend`).
- `ALERT_THRESHOLD`: umbral $\tau$ (default `0.25`).
- `ALERT_PROBABILITY_THRESHOLD`: umbral de probabilidad posterior (default `0.70`).
- `PRIOR_EFFECTIVE_WEIGHT`: peso efectivo $M$ de la previa empírica (default `20`).
- `MIN_RESPONSES`: $n_{\min}$ para clasificar un segmento (default `5`).
- `ANONYMITY_MIN_N`: mínimo por modalidad `aula`/`distancia` para exponer porcentajes (default `5`).

## Contratos y Reglas Críticas
1. **Red interna:** En Docker Compose solo se expone el puerto interno `8000` en `mote-network` (sin publicar al host).
2. **Privacidad:** Nunca envíes `roomId`, `courseId`, `userId`, `objective`, texto libre de estudiantes ni métricas de modalidades con `hiddenForAnonymity: true` al proveedor LLM.
3. **Historial de curso:** Cada elemento de `segmentsAnalysis` debe conservar `rawMetrics.quickResponses` (`total`, `incomprehensionCount`, `negativeAffectCount`) y `rawMetrics.type` porque `CourseService.getCourseHistory` en `mote-backend` los lee en sesiones futuras.
4. **Prior escalado:** `CourseService` acumula conteos sin escalar (`1 + k`, `1 + n - k`); este servicio escala la tasa empírica a peso efectivo $M$ para evitar que el historial endurezca en exceso la previa tras múltiples sesiones.
5. **Garantía de consistencia:** Ningún borrador LLM llega al docente si falla la verificación numérica; siempre se devuelve la plantilla determinista con `narrativeSource: "template"` y `passedVerification: true`.
