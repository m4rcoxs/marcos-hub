# Puesta en marcha

Guía para tener tu propia copia del HUB, en local y publicada en internet
(Vercel + Supabase, gratis). Es una app de **un solo usuario**: una
contraseña, un chat de Telegram y un calendario de iCloud.

```
frontend/  Vite + React + TypeScript + Tailwind v4 + TanStack Query + Zustand + dnd-kit + Motion
backend/   FastAPI + SQLModel (SQLite en local, Postgres publicada) + caldav + LLM compatible con OpenAI + Telegram
api/       Entrada de Vercel: sirve el backend como función serverless
```

## En local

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
Tests: `python -m pytest -q` (usan una BD temporal y un LLM falso, no gastan API).

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Abre http://localhost:5173. Vite redirige `/api` al backend.

### 3. Variables (`backend/.env`)

Todas están explicadas en `backend/.env.example`. Sin rellenar ninguna, la app
funciona en local sin IA, con un calendario local y sin contraseña.

| Variable | Qué es |
|---|---|
| `APP_PASSWORD` | Contraseña para entrar. Vacía = sin login (solo en local) |
| `SESSION_SECRET` | Cadena larga al azar que firma las sesiones. Cambiarla cierra todas |
| `GROQ_API_KEY` | Clave de [Groq](https://console.groq.com/keys): el chat (web y Telegram) y las notas de voz |
| `GEMINI_API_KEY` | Clave de [Google AI Studio](https://aistudio.google.com/apikey): las noticias |
| `GROQ_MODEL` / `GEMINI_MODEL` / `GROQ_TRANSCRIBE_MODEL` | Opcionales: cambia el modelo si el de por defecto se retira |
| `GEMINI_DAILY_LIMIT` | Consultas gratis de Gemini al día (por defecto 20): de aquí sale cuántas veces se pueden actualizar a mano las noticias |
| `LLM_PROVIDER` / `LLM_API_KEY` / `LLM_MODEL` | Alternativa a las dos claves de arriba: un solo proveedor (`gemini`, `groq` u `openai`) |
| `ICLOUD_USER` | Tu Apple ID |
| `ICLOUD_APP_PASSWORD` | Contraseña **de aplicación** (account.apple.com → Inicio de sesión y seguridad) |
| `ICLOUD_CALENDARS` | Opcional: calendarios a mostrar, separados por comas |
| `CALENDAR_READ_ONLY` | Por defecto `true`: la app solo lee el calendario |
| `TELEGRAM_BOT_TOKEN` | Token del bot (de @BotFather). Vacío = sin Telegram |
| `TELEGRAM_CHAT_ID` | Tu chat: el bot solo te obedece y te escribe a ti |
| `CHECKIN_MORNING` / `CHECKIN_EVENING` | Hora local `HH:MM` del plan de la mañana y del resumen del domingo por la noche |
| `APP_URL` | La dirección de tu web publicada (va en los enlaces de los mensajes) |
| `TELEGRAM_WEBHOOK_SECRET` / `CRON_SECRET` / `HEALTH_SECRET` | Solo al publicar: ver más abajo |

Con claves de Groq y de Gemini a la vez, si una falla o se queda sin cuota se
pasa a la otra.

### 4. Telegram (en local)

1. Pon `TELEGRAM_BOT_TOKEN` en `backend/.env` y arranca el backend.
2. Escribe cualquier cosa al bot: te contesta con tu chat id.
3. Pon ese número en `TELEGRAM_CHAT_ID` y reinicia.

A partir de ahí puedes hablarle como a la barra de la web, también con notas
de voz. `/hoy`, `/resumen`, `/semana`, `/noticias` y `/tareas` responden al
momento. En local el bot usa long polling: no necesita URL pública, pero no
puede tener un webhook activo a la vez (`python -m scripts.telegram_webhook
delete` lo quita).

Los mensajes automáticos (el plan de la mañana y el resumen del domingo) son
**avisos de la web**: llegan al móvil como notificación cuando activas
Ajustes → Avisos en ese dispositivo (en el iPhone, con la web añadida a la
pantalla de inicio). Mientras ningún dispositivo los tenga activados, salen
también por Telegram.

## Publicar (Vercel + Supabase, serverless)

Publicada, la app no tiene ningún proceso encendido: el código se despierta
cuando abres la web, cuando Telegram avisa de un mensaje (webhook) o cuando
Supabase llama cada 10 minutos (cron).

| En local | Publicada |
|---|---|
| SQLite en `backend/data/` | Postgres de Supabase |
| El bot pregunta a Telegram (polling) | Telegram llama a `/api/telegram/webhook` |
| Un bucle mira la hora de los avisos | `pg_cron` llama a `/api/cron/tick` |
| iCloud se sincroniza cada minuto | Se sincroniza al abrir la web y al leer, si la caché tiene más de un minuto |
| Cambios en vivo al navegador (SSE) | La web repasa cada 30 s y al volver a ella |

Pasos:

1. **Supabase.** Crea un proyecto. En *Connect* copia la cadena **Transaction
   pooler** (puerto 6543) con tu contraseña de la base de datos. Las tablas se
   crean solas en el primer arranque.
2. **Código.** Haz un fork de este repositorio (`.env` no se sube nunca: está
   en `.gitignore`).
3. **Vercel.** *Add New → Project*, importa el repositorio y deja la raíz tal
   cual (`vercel.json` ya dice cómo construirlo). En *Environment Variables*:
   - `DATABASE_URL` = la cadena del paso 1
   - `APP_PASSWORD` = una contraseña larga (sin ella la API no responde)
   - `SESSION_SECRET` = una cadena larga al azar
   - `GROQ_API_KEY` y/o `GEMINI_API_KEY`
   - `APP_URL` = `https://TU-APP.vercel.app`
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` si quieres el bot
   - `TELEGRAM_WEBHOOK_SECRET` y `CRON_SECRET` = dos cadenas aleatorias largas
   - `ICLOUD_USER`, `ICLOUD_APP_PASSWORD` si quieres tu calendario de iCloud
   - `CORS_ORIGINS` no hace falta (web y API comparten dominio)
4. **Webhook de Telegram.** Con el mismo `TELEGRAM_BOT_TOKEN` y
   `TELEGRAM_WEBHOOK_SECRET` en tu `backend/.env` local:
   ```bash
   cd backend && python -m scripts.telegram_webhook set https://TU-APP.vercel.app
   ```
5. **Tareas programadas.** En Supabase → *SQL Editor*, ejecuta
   `backend/scripts/supabase_cron.sql` tras poner tu dominio y tu `CRON_SECRET`.
6. **Instalar.** Abre `https://TU-APP.vercel.app`: en iPhone/iPad, Safari →
   Compartir → "Añadir a pantalla de inicio"; en Windows, Edge/Chrome →
   "Instalar". Luego, en cada dispositivo, Ajustes → Avisos.

Si aún no sabes tu `TELEGRAM_CHAT_ID`, despliega sin él, escribe al bot y te
lo dirá; añádelo en Vercel y vuelve a desplegar.

### Pasos desde Salud (iPhone, opcional)

Una web no puede leer la app Salud, así que un atajo del iPhone manda los
pasos del día:

1. Pon `HEALTH_SECRET` en Vercel (una contraseña larga inventada).
2. En la app Atajos, crea un atajo: *Buscar muestras de salud* (Pasos, hoy) →
   *Calcular estadísticas* (suma) → *Obtener contenido de URL* con
   `POST https://TU-APP.vercel.app/api/health/steps`, cabecera
   `Authorization: Bearer TU_HEALTH_SECRET` y cuerpo JSON `{"steps": <la suma>}`.
3. En *Automatización*, haz que se ejecute cada noche (o varias veces al día:
   se guarda el mayor).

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
  → task_service.create_task()  → base de datos
  → (en local) bus.publish("tasks.changed") → SSE /api/events
  → la lista de tareas se repinta sola
```

La IA y la interfaz usan los mismos servicios del backend, así que cualquier
cambio (a mano, por la IA o desde Telegram) se comporta igual.

## Limitaciones conocidas

- Pensado para un solo usuario: una contraseña (`APP_PASSWORD`), un chat de
  Telegram y un calendario.
- iCloud no avisa de los cambios: los hechos fuera de la app tardan hasta un
  minuto en aparecer. "Sincronizar ahora" en Ajustes lo fuerza.
- Los eventos recurrentes se muestran, pero se editan desde la app Calendario.
- Publicada no hay canal en vivo: lo que cambie la IA por Telegram tarda hasta
  30 s en verse en una web ya abierta.
- Un aviso programado puede llegar hasta 10 minutos después de su hora (el
  cron pasa cada 10).

## Estructura

```
backend/app/
  main.py                 arranque, rutas y registro de errores
  config.py               variables de entorno
  auth.py                 login, sesiones y límite de intentos
  db.py / kv.py           base de datos y almacén clave-valor
  models.py / schemas.py  tablas y contratos de la API
  services/               tareas, calendario, notas, hábitos, suscripciones,
                          proyectos, noticias, avisos, cuota de IA, errores
  integrations/           calendar/ (iCloud y local) · telegram.py · speech.py
  agent/                  llm.py · tools.py · prompts.py · runner.py · checkin.py
  api/                    una ruta por sección, hooks.py (webhook y cron)
frontend/src/
  components/             una carpeta por sección + Popover, Swipe, DatePicker…
  hooks/                  datos de cada sección (TanStack Query)
  stores/                 uiStore · chatStore · toastStore (Zustand)
  lib/                    api · dates · routes · types
middleware.ts             portero: sin sesión, solo se ve /login.html
```
