# HUB — panel personal con asistente de IA

[English](README.md) · **Español**

Un hub personal que uso cada día en el iPhone, el iPad y el portátil con
Windows: tareas, entregas, mi calendario de iCloud, notas, hábitos,
suscripciones, proyectos y las noticias del día, todo en una web instalable
(PWA) con diseño al estilo Apple. Lo central es un asistente con IA que
entiende lenguaje normal, en la web y por Telegram: le digo "tengo que
entregar un informe el lunes" y ya está apuntado.

Todas las capturas usan datos inventados.

<p align="center">
  <img src="docs/screenshots/desktop-home.png" alt="Inicio: calendario semanal, próximos eventos y entregas, tareas" width="100%">
</p>

<p align="center">
  <img src="docs/screenshots/mobile-home.png" alt="Inicio en el iPhone, con la barra de cristal" width="19%">
  <img src="docs/screenshots/mobile-taskcenter.png" alt="Centro de tareas con subtareas" width="19%">
  <img src="docs/screenshots/mobile-notices.png" alt="Aviso con el plan de la mañana" width="19%">
  <img src="docs/screenshots/mobile-habits.png" alt="Anillos de hábitos y pasos" width="19%">
  <img src="docs/screenshots/mobile-news.png" alt="Resumen de noticias del día" width="19%">
</p>

## Qué hace

- **Inicio**: calendario (día, semana, mes) sincronizado con iCloud, próximos
  eventos y entregas (las vencidas arriba, en rojo) y una lista de tareas que
  se ordena arrastrando.
- **Asistente con IA**: una barra abajo en todas las pantallas y el mismo
  asistente en Telegram (también con **notas de voz**, que pasa a texto con
  Whisper). Apunta tareas y entregas, consulta el calendario y anota notas,
  hábitos y suscripciones usando herramientas (*tool calling*). Si
  *menciono* algo que tengo que hacer, lo apunta solo y me lo dice.
- **Plan de la mañana**: un solo aviso al día (notificación web, Web Push),
  escrito por la IA: lo que viene en las dos próximas semanas, cómo voy en
  cada asignatura y qué adelantar hoy, cuánto rato y por qué.
- **Centro de tareas**: cada tarea con sus **subtareas**, desplegadas justo
  debajo del título (un diseño que dibujé en el iPad). Marcar la última
  subtarea completa la tarea; completar la tarea las completa todas, y
  deshacer recupera justo lo que cambió.
- **Tablero**: las mismas tareas en un kanban (Tareas / En progreso / Hecho
  hoy) con arrastrar y soltar entre columnas, con ratón y en táctil; las
  subtareas se despliegan dentro de cada tarjeta.
- **Entregas de la universidad, solas**: cada pocas horas lee el calendario
  exportado del Campus Virtual (Moodle) y convierte las fechas de entrega en
  entregas, sin pisar nada de lo que ya he completado, movido o borrado.
- **Notas**: asignaturas con media normal o ponderada; si solo queda un
  examen, dice qué nota hace falta para aprobar.
- **Hábitos**: anillos semanales al estilo del Apple Watch, rachas y un anillo
  de pasos diario que llega solo desde Salud del iPhone con un atajo.
- **Noticias**: cada mañana lee los RSS de varios periódicos y una IA elige y
  resume lo más relevante (titular, enlace y medio salen siempre del
  periódico, nunca de la IA). Un botón de actualizar sabe cuánta cuota
  gratuita de IA queda sin dejar sin resumen la mañana siguiente.
- **Suscripciones, proyectos y ajustes**: gasto al mes y al año, fichas de
  proyecto con enlaces y contactos, color y orden del menú compartidos entre
  dispositivos, sesiones abiertas y un **registro de errores** propio (del
  servidor, la IA, las integraciones y el navegador de cada dispositivo).

<p align="center">
  <img src="docs/screenshots/desktop-taskcenter.png" alt="Centro de tareas con subtareas" width="49%">
  <img src="docs/screenshots/desktop-taskboard.png" alt="Tablero: kanban con subtareas" width="49%">
  <img src="docs/screenshots/desktop-habits.png" alt="Hábitos y pasos" width="49%">
  <img src="docs/screenshots/desktop-grades.png" alt="Notas con la nota necesaria para aprobar" width="49%">
  <img src="docs/screenshots/desktop-projects.png" alt="Proyectos" width="49%">
</p>

## Lo técnico

- **Todo serverless y todo gratis.** FastAPI funciona como función de Vercel
  (plan Hobby), los datos están en Postgres de Supabase y `pg_cron` de
  Supabase despierta la app cada 10 minutos para lo programado. No hay ningún
  proceso encendido: todo el estado está en la base de datos, nunca en
  memoria.
- **Dos proveedores de IA gratuitos en cadena.** Groq (`gpt-oss-120b`) para el
  chat y Gemini para las noticias; si uno falla o se queda sin cuota, entra el
  otro. Prompts, herramientas e historial se mantienen pequeños para caber en
  el límite de tokens por minuto de Groq. La cuota diaria de Gemini se cuenta
  petición a petición.
- **Los mismos servicios para todo.** La API, el asistente de la web y el bot
  de Telegram llaman a la misma capa de servicios: un cambio hecho a mano, por
  la IA o desde Telegram se comporta igual.
- **Seguridad para una app de un solo usuario abierta a internet.** Un
  "portero" (Routing Middleware de Vercel) no entrega la interfaz a quien no
  tenga una cookie firmada; sesiones en el servidor que se pueden cerrar de
  verdad ("cerrar las demás sesiones"); límite de intentos de contraseña
  guardado en la BD y contado de golpe, para que los intentos simultáneos no
  se cuelen; aviso al entrar desde un dispositivo nuevo; CSP estricta y
  cabeceras de seguridad. Auditada en busca de fallos y de seguridad en
  diciembre de 2026.
- **Rápida al abrir.** La función corre en la misma región que la base de
  datos (Dublín), los archivos con huella se guardan un año en el
  dispositivo, la letra va dentro de la web en vez de venir de Google Fonts
  y al abrir no se despierta ninguna función del servidor que no haga
  falta. Una pantalla de carga animada, pintada en un canvas fuera de
  React, se queda hasta que la sección abierta tiene sus datos.
- **Web Push sin configurar nada.** Las claves VAPID se crean solas la primera
  vez y se guardan en la base de datos; los dispositivos que ya no responden
  se olvidan solos.
- **Calendario de iCloud por CalDAV** (solo lectura), con caché en Postgres y
  una huella del contenido para no reescribir nada si nada ha cambiado.
- **PWA que se siente nativa.** En el iPhone, una barra de pestañas de
  "cristal líquido" como la de iOS 26, cuya burbuja se arrastra de una
  pestaña a otra (y se vuelve lupa), y la barra del asistente justo encima
  del teclado. Animaciones con muelles sin rebote, deslizar
  para completar o borrar, ordenar manteniendo pulsado, ruedas de fecha como
  las de iOS, `prefers-reduced-motion`, deshacer al completar y al borrar, y
  muchos arreglos para rarezas de iOS 26 y iPadOS (explicados en
  [`CLAUDE.md`](CLAUDE.md)).
- **Tests.** Batería de tests del backend con pytest (BD temporal e IA falsa).

## Tecnologías

```
frontend/   Vite · React 19 · TypeScript · Tailwind CSS v4 · TanStack Query · Zustand · dnd-kit · Motion
backend/    FastAPI · SQLModel · PostgreSQL (SQLite en local) · caldav · pywebpush
            cliente de LLM compatible con OpenAI (Groq, Gemini) · API de bots de Telegram
api/        entrada de Vercel (sirve el backend como función serverless)
middleware.ts   Routing Middleware de Vercel (el portero del login)
```

## Probarlo en local

Hace falta Python 3.11+ y Node 20+.

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env              # tal cual funciona: sin IA, calendario local y sin login
uvicorn app.main:app --reload --port 8000
```

```bash
cd frontend
npm install
npm run dev                       # http://localhost:5173
```

Tests: `cd backend && python -m pytest -q`.

## Montar tu propia copia

Está pensado para una sola persona (una contraseña, un chat de Telegram, un
calendario), pero puedes montar tu copia gratis. La guía paso a paso está en
[`docs/SETUP.md`](docs/SETUP.md): Supabase, Vercel, variables de entorno,
webhook de Telegram, tareas programadas y el atajo de pasos del iPhone.

## Cómo se hizo

Diseñé el producto, tomé todas las decisiones de funcionamiento y de diseño y
lo he probado a diario en mis dispositivos. El código lo escribí junto a
[Claude Code](https://claude.com/claude-code), el agente de programación con
IA de Anthropic. [`CLAUDE.md`](CLAUDE.md) es la memoria del proyecto con la
que trabaja: arquitectura, reglas del producto y cada trampa encontrada por
el camino.

## Licencia

Copyright © 2026 [@m4rcoxs](https://github.com/m4rcoxs).

Publicado con la [GNU Affero General Public License v3.0](LICENSE)
(AGPL-3.0). Puedes usarlo, estudiarlo y modificarlo; si publicas una versión
modificada, o la ofreces como servicio web a otros, tienes que publicar su
código con la misma licencia y mantener la autoría.
