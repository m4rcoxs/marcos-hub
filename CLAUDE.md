# Marcos HUB — contexto para Claude

Hub personal de Marcos: web instalable (PWA) que usa en iPhone, iPad y un
portátil Windows. Diseño al estilo Apple. Lo central es un asistente con IA
que también le habla por Telegram (check-ins diarios de mañana y noche).

Marcos no es programador de oficio: escríbele en español, con pasos concretos
(dónde pulsar, qué pegar) y sin jerga. Suele mandar capturas de pantalla.
Nunca le pidas que pegue secretos en el chat: van en Vercel o en `backend/.env`.

## Producción

- Web: https://marcos-hub-rho.vercel.app (proyecto de Vercel, plan Hobby).
- Repo privado: github.com/logical-way/marcos-hub. Rama `main` = producción:
  cada push despliega. **Marcos hace él los `git push`**; tú dejas commits
  locales y le das el comando.
- Base de datos: Postgres de Supabase (proyecto "Personal HUB"), vía pooler en
  modo transacción. En Supabase hay además tablas antiguas suyas
  (`academic_grades`, `academic_tasks`, `daily_metrics`, `projects_and_roles`)
  que la app no usa: no las toques sin preguntar.
- Telegram: bot "Hub de Marcos" por webhook. Check-ins: `pg_cron` de Supabase
  llama a `/api/cron/tick` cada 10 min (ver `backend/scripts/supabase_cron.sql`).
- IA: dos proveedores gratuitos en cadena (`app/agent/llm.py`, `FallbackLLM`).
  El chat (web y Telegram) usa **Groq** (`GROQ_API_KEY`, por defecto
  `openai/gpt-oss-120b`) y las noticias **Gemini** (`LLM_*` o
  `GEMINI_API_KEY`); si uno falla o se queda sin cuota, se pasa al otro.
  Groq limita los **tokens por minuto** (~8K): cuida el tamaño de lo que se
  manda (prompt, herramientas, historial).
- Calendario: iCloud por CalDAV, **solo lectura** (`CALENDAR_READ_ONLY`).

## Arquitectura

```
frontend/  Vite + React 19 + TS + Tailwind v4 + TanStack Query + Zustand + dnd-kit + Motion
backend/   FastAPI + SQLModel + caldav + LLM compatible con OpenAI + Telegram
api/       index.py: entrada de Vercel (sirve backend/app como función serverless)
vercel.json  web estática (frontend/dist) + función Python en /api/*
```

Es **serverless**: no hay ningún proceso encendido. Todo lo nuevo debe
funcionar así: estado en la base de datos (`app/kv.py`), nunca en memoria del
proceso; nada de bucles en segundo plano. En local (`settings.serverless`
falso) sí hay bucles: polling de Telegram, sync de iCloud y SSE en vivo.

- `app/config.py` — variables de entorno (ver `backend/.env.example`).
- `app/auth.py` — login de un solo usuario (`APP_PASSWORD` + cookie firmada).
  Publicada sin contraseña, la API responde 503.
- `app/db.py` — motor SQLite (local) o Postgres (producción). `init_db()` corre
  en cada arranque en frío y se salta todo si `SCHEMA_VERSION` coincide con la
  guardada. **Si añades una tabla o columna, sube `SCHEMA_VERSION`** y, para
  columnas en tablas existentes, añádelas en `_add_missing_columns`.
- `app/services/` — lógica de tareas, calendario y escolar (la usan la API y la IA).
- `app/agent/` — LLM, herramientas, prompts (por canal web/telegram) y check-ins.
- `app/integrations/telegram.py` — bot (webhook en producción, polling en local).
- `app/api/hooks.py` — webhook de Telegram y cron, cada uno con su secreto.

## Modelo de datos y reglas de producto

- **Tareas** (`task`): `planned_date` = día en que piensa hacerla;
  `due_date` = fecha de entrega. El backend rechaza planificar después de la entrega.
- **Entregas** = tareas con `due_date`. Tienen `color` (orange, green, purple,
  pink, yellow; el azul queda para los eventos de Apple). Solo las entregas
  salen en el calendario y en "Próximos eventos y entregas".
- La tarjeta "Tareas" muestra solo tareas **sin** entrega. Las entregas se
  crean con el "+" del calendario y se gestionan con un menú emergente al
  pulsarlas en el calendario; en "Próximos" se completan con un tick y las
  vencidas quedan arriba en rojo.
- **Escolar → Notas** (`subject`, `exam`): asignaturas plegables con exámenes;
  nota final por media o ponderada (pesos en %), calculada en el servidor con
  lo ya calificado ("Hasta ahora").
- **Suscripciones** (`subscription`): una sola lista siempre abierta; cada una
  con precio en euros por mes o por año. Arriba, el gasto total al mes y al año
  (lo calcula el servidor; cada ruta devuelve la lista entera con los totales).
- **Noticias** (`app/services/news_service.py`): a la hora del check-in de la
  mañana, el cron lee los RSS de `FEEDS` (España, Economía, Tecnología,
  Deportes; últimas 24 h, 6 por medio), Gemini elige 6 y escribe el resumen (una sola
  llamada al día) y se guarda en `kv` (`news.digest`). Titular, enlace y medio
  salen siempre del periódico, nunca de la IA; sin IA se eligen las más
  recientes de cada tema. El check-in de la mañana termina con **solo los
  titulares**. Si el cron falla, `GET /api/news` lo prepara al abrir la sección.
- Menú lateral: áreas con apartados (`SECTIONS` en `components/Menu/Menu.tsx`).
  Proyectos y Hábitos están aún como "Próximamente".

## Estilo de interfaz

Estilo Apple (usa la skill `apple-design` si está disponible): tokens de color
en `frontend/src/index.css` (`--color-*` y `[data-task-color]`), tarjetas
`.card`, controles segmentados tipo iOS, menús anclados a lo pulsado en vez de
ventanas modales, springs sin rebote, respeta `prefers-reduced-motion`. Marcos
rechazó una hoja modal genérica por "no ser estilo Apple": cuida estos detalles.
Comprueba siempre tamaño escritorio y móvil (375 px).

**Borrar siempre pide confirmación** con `useConfirmDelete()` de
`components/Popover.tsx`: aviso anclado a lo pulsado, "Eliminar" en rojo y
"Cancelar" por defecto. Es obligatorio en todo lo nuevo que se pueda borrar
(lo pidió Marcos); nunca `confirm()` del navegador ni "toca dos veces".
Además, completar y borrar se pueden **deshacer** unos segundos con
`showToast(mensaje, deshacer)` (`stores/toastStore.ts`): borrar es definitivo
en el servidor, así que deshacer vuelve a crear lo borrado. Hazlo igual en lo nuevo.

Otros patrones de la interfaz: selectores con `components/Segmented.tsx`
(pastilla deslizante); en táctil, las tareas se deslizan (derecha completa,
izquierda pide borrar) y se ordenan manteniendo pulsado; las secciones se
cargan con `lazy()` en `App.tsx` (añade así las nuevas).

## Cómo trabajar aquí

- Tests del backend: `cd backend && .venv\Scripts\python -m pytest -q` (BD temporal, LLM falso).
- Frontend: `npm --prefix frontend run build` (incluye el typecheck).
- Servidores de desarrollo: `.claude/launch.json` (backend :8000, frontend :5173).
  El `backend/.env` local tiene `APP_PASSWORD`, así que la API local pide login:
  para probar la interfaz arranca un backend aparte con una BD temporal y las
  variables secretas vacías, y ciérralo al acabar.
- Vite a veces se queda con una versión vieja de un archivo tras varias
  ediciones seguidas: si el navegador muestra un error que no cuadra con el
  código, toca el archivo (`LastWriteTime`) y recarga.
- Commits: en español, explicando el porqué. Deja el commit en local y dile a
  Marcos que haga `git push`.
