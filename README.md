# Marcos HUB

Dashboard personal minimalista: calendario sincronizado con iCloud, lista de
tareas con drag-and-drop y un agente IA en la barra inferior que entiende
lenguaje natural ("añade una reunión mañana a las 10", "¿qué tengo hoy?").

```
frontend/  Vite + React + TypeScript + Tailwind v4 + TanStack Query + Zustand + dnd-kit + Motion
backend/   FastAPI + SQLModel (SQLite en local, Postgres publicada) + caldav + LLM compatible con OpenAI + Telegram
api/       Entrada de Vercel: sirve el backend como función serverless
```

## Puesta en marcha

Necesitas Python 3.11+ y Node 20+.

### 1. Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env               # y rellénalo (ver abajo)
uvicorn app.main:app --reload --port 8000
```

Comprueba que responde en http://localhost:8000/docs.
Tests: `pytest` (usan una BD temporal y un LLM falso, no gastan API).

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Abre http://localhost:5173. Vite redirige `/api` al backend.

### 3. Credenciales (`backend/.env`)

| Variable | Qué es |
|---|---|
| `LLM_PROVIDER` | `gemini` o `groq` |
| `LLM_API_KEY` | Clave del proveedor (Google AI Studio / Groq Console) |
| `LLM_MODEL` | Modelo con function calling. Comprueba el nombre vigente en la web del proveedor |
| `ICLOUD_USER` | Tu Apple ID |
| `ICLOUD_APP_PASSWORD` | Contraseña **de aplicación** (account.apple.com → Inicio de sesión y seguridad) |
| `ICLOUD_CALENDARS` | Opcional: calendarios a mostrar, separados por comas |
| `ICLOUD_DEFAULT_CALENDAR` | Opcional: dónde crea eventos la IA |
| `TELEGRAM_BOT_TOKEN` | Token del bot (de @BotFather). Vacío = sin Telegram |
| `TELEGRAM_CHAT_ID` | Tu chat: el bot solo te obedece y te escribe a ti |
| `CHECKIN_MORNING` / `CHECKIN_EVENING` | Hora local `HH:MM` de los check-ins diarios. Vacío = desactivado |

| `APP_PASSWORD` | Contraseña para entrar. Vacía = sin login (solo en local) |
| `TELEGRAM_WEBHOOK_SECRET` / `CRON_SECRET` | Solo al publicar: ver "Publicar" |

### 4. Telegram (en local)

1. Pon `TELEGRAM_BOT_TOKEN` en `backend/.env` y arranca el backend.
2. Escribe cualquier cosa al bot: te contesta con tu chat id.
3. Pon ese número en `TELEGRAM_CHAT_ID` y reinicia.

A partir de ahí puedes hablarle como a la barra de la web, y él te escribe a
las horas de check-in (`/hoy` y `/resumen` los lanzan al momento). En local el
bot usa long polling: no necesita URL pública, pero no puede tener un webhook
activo a la vez (`python -m scripts.telegram_webhook delete` lo quita).

Las tareas tienen dos fechas: `due_date` (entrega) y `planned_date` (día en
que piensas hacerla). El asistente reorganiza moviendo `planned_date`, y el
backend rechaza cualquier plan posterior a la entrega.

## Publicar (Vercel + Supabase, serverless)

Publicada, la app no tiene ningún proceso encendido: el código se despierta
cuando abres la web, cuando Telegram avisa de un mensaje (webhook) o cuando
Supabase llama cada 10 minutos para los check-ins (cron).

| En local | Publicada |
|---|---|
| SQLite en `backend/data/` | Postgres de Supabase |
| El bot pregunta a Telegram (polling) | Telegram llama a `/api/telegram/webhook` |
| Un bucle mira la hora de los check-ins | `pg_cron` llama a `/api/cron/tick` |
| iCloud se sincroniza cada minuto | Se sincroniza al leer, si la caché tiene más de un minuto |
| Avisos en vivo al navegador (SSE) | La web refresca cada 30 s y al volver a ella |

Pasos:

1. **Supabase.** Crea un proyecto (o usa el que tengas). En *Connect* copia la
   cadena **Transaction pooler** (puerto 6543) con tu contraseña de la base de
   datos. Las tablas se crean solas en el primer arranque.
2. **Código.** Sube esta carpeta a un repositorio privado de GitHub
   (`.env` no se sube: está en `.gitignore`).
3. **Vercel.** *Add New → Project*, importa el repositorio y deja la raíz tal
   cual (`vercel.json` ya dice cómo construirlo). En *Environment Variables*
   pon las de `backend/.env.example`:
   - `DATABASE_URL` = la cadena del paso 1
   - `APP_PASSWORD` = una contraseña larga (sin ella la API no responde)
   - `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`
   - `TELEGRAM_WEBHOOK_SECRET` y `CRON_SECRET` = dos cadenas aleatorias largas
   - `ICLOUD_USER`, `ICLOUD_APP_PASSWORD` si quieres tu calendario de iCloud
   - `CORS_ORIGINS` no hace falta (web y API comparten dominio)
4. **Webhook de Telegram.** Con el mismo `TELEGRAM_BOT_TOKEN` y
   `TELEGRAM_WEBHOOK_SECRET` en tu `backend/.env` local:
   ```bash
   cd backend && python -m scripts.telegram_webhook set https://TU-APP.vercel.app
   ```
5. **Check-ins.** En Supabase → *SQL Editor*, ejecuta
   `backend/scripts/supabase_cron.sql` tras poner tu dominio y tu `CRON_SECRET`.
6. **Instalar.** Abre `https://TU-APP.vercel.app`: en iPhone/iPad, Safari →
   Compartir → "Añadir a pantalla de inicio"; en Windows, Edge/Chrome → "Instalar".

Si aún no sabes tu `TELEGRAM_CHAT_ID`, despliega sin él, escribe al bot y te
lo dirá; añádelo en Vercel y vuelve a desplegar.

## iCloud

Sin credenciales de iCloud la app funciona con un calendario local, útil para
desarrollar la interfaz. Para probar solo la conexión con iCloud:

```bash
cd backend && python -m scripts.probe_icloud
```

## Cómo fluye un cambio

```
"Añade comprar cartón pluma"
  → POST /api/chat → agente (LLM + function calling)
  → task_service.create_task()  → SQLite
  → bus.publish("tasks.changed") → SSE /api/events
  → useServerEvents() invalida ["tasks"] → el To-Do se repinta solo
```

La IA y la UI usan los mismos servicios del backend, así que cualquier cambio
(hecho a mano, por la IA o desde el iPhone vía sincronización) llega al
navegador por el mismo canal.

## Limitaciones conocidas

- iCloud no tiene push: los cambios hechos fuera de la app tardan hasta
  `ICLOUD_POLL_SECONDS` en aparecer. "Sincronizar ahora" en Ajustes lo fuerza.
- Los eventos recurrentes se muestran, pero se editan desde la app Calendario.
- Pensado para un solo usuario: el login es una única contraseña
  (`APP_PASSWORD`) y una cookie de sesión de 30 días.
- Publicada no hay avisos en vivo: lo que cambie la IA por Telegram tarda
  hasta 30 s en verse en una web ya abierta.
- Un check-in puede llegar hasta 10 minutos después de su hora (el cron pasa
  cada 10).

## Estructura

```
backend/app/
  main.py                 arranque, CORS, sync en segundo plano
  config.py               variables de entorno
  models.py / schemas.py  tablas y contratos de la API
  event_bus.py            pub/sub para SSE
  services/               lógica de tareas y calendario (la usan API e IA)
  integrations/calendar/  base.py (interfaz) · icloud.py (CalDAV) · local.py
  agent/                  llm.py · tools.py · prompts.py · runner.py
  api/                    tasks · calendar · chat (NDJSON) · events (SSE)
frontend/src/
  components/             Menu · Calendar · TodoList · ChatBar · Archive · Settings
  hooks/                  useTasks · useEvents · useServerEvents
  stores/                 uiStore · chatStore (Zustand)
  lib/                    api · dates · types
```
