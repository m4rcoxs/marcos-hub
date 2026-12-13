<div align="center">

<img src="frontend/public/icons/icon-192.png" alt="HUB" width="96" height="96">

# HUB

**Panel personal con asistente de IA: tareas, entregas, calendario, notas y hábitos en una sola web instalable.**

[![Tests](https://github.com/m4rcoxs/marcos-hub/actions/workflows/pruebas.yml/badge.svg)](https://github.com/m4rcoxs/marcos-hub/actions/workflows/pruebas.yml)
[![Licencia: AGPL v3](https://img.shields.io/badge/licencia-AGPL--3.0-blue.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169e1?logo=postgresql&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-serverless-000?logo=vercel&logoColor=white)

[English](README.md) · **Español**

[Qué hace](#qué-hace) · [Arquitectura](#arquitectura) · [Lo técnico](#lo-técnico) · [Probarlo en local](#probarlo-en-local) · [Montar tu copia](#montar-tu-propia-copia)

</div>

<br>

https://github.com/user-attachments/assets/d767a77d-1efc-48ec-96ea-198808372759

<p align="center">
  <img src="docs/screenshots/desktop-home.png" alt="Inicio: calendario semanal, próximos eventos y entregas, tareas" width="100%">
</p>

Lo uso cada día en el iPhone, el iPad y el portátil con Windows. Lo central
es un asistente con IA que entiende lenguaje normal, en la web y por
Telegram: le escribo *"tengo que entregar el trabajo de Estadística el
viernes"* y ya está apuntado, con su fecha de entrega, y además me dice
cuándo empezarlo.

> Todas las capturas y el vídeo usan datos inventados.

## De un vistazo

| | |
|---|---|
| 🤖 **Asistente con IA que usa herramientas** | Apunta tareas y entregas, consulta el calendario, anota notas, hábitos y suscripciones; en la web y por Telegram, también con notas de voz. |
| ☀️ **Un solo plan por la mañana** | Una notificación web escrita por la IA: lo que viene en las dos próximas semanas y qué adelantar hoy. |
| 🎓 **Pensado para la universidad** | Entregas que llegan solas del Campus Virtual, notas con "lo que necesitas para aprobar" y un seguimiento de becas y ayudas. |
| 📱 **Se siente nativa en iOS** | PWA instalable con barra de pestañas de "cristal líquido", deslizar para actuar, animaciones con muelles y deshacer en todo. |
| 💸 **Todo serverless y todo gratis** | Funciones de Vercel + Postgres de Supabase + dos proveedores de IA gratuitos en cadena. No hay nada encendido. |

## Qué hace

- **Inicio**: calendario (día, semana, mes) sincronizado con iCloud, próximos
  eventos y entregas (las vencidas arriba, en rojo) y una lista de tareas que
  se ordena arrastrando.
- **Asistente con IA**: una barra abajo en todas las pantallas y el mismo
  asistente en Telegram (también con **notas de voz**, que pasa a texto con
  Whisper). Trabaja con herramientas (*tool calling*) sobre los mismos
  servicios que usa la web. Si *menciono* algo que tengo que hacer, lo apunta
  solo y me lo dice.
- **Plan de la mañana**: un solo aviso al día (notificación web, Web Push),
  escrito por la IA: exámenes y entregas de las dos próximas semanas, cómo
  voy en cada asignatura y qué adelantar hoy, cuánto rato y por qué.
- **Centro de tareas**: cada tarea con sus **subtareas**, desplegadas justo
  debajo del título (un diseño que dibujé en el iPad). Marcar la última
  subtarea completa la tarea; completar la tarea las completa todas, y
  deshacer recupera justo lo que cambió.
- **Tablero**: las mismas tareas en un kanban (Tareas / En progreso / Hecho
  hoy) con arrastrar y soltar entre columnas, con ratón y en táctil.
- **Entregas de la universidad, solas**: cada pocas horas lee el calendario
  exportado del Campus Virtual (Moodle) y convierte las fechas de entrega en
  entregas, sin pisar nada de lo que ya he completado, movido o borrado.
- **Notas**: asignaturas con media normal o ponderada; si solo queda un
  examen, dice qué nota hace falta para aprobar.
- **Becas y ayudas**: una lista (universidad, Ministerio, Junta, transporte)
  ordenada por su último plazo conocido: abiertas ahora, abren pronto o
  esperando la próxima convocatoria. Cada semana vuelve a leer las webs
  oficiales y los boletines (BOE, BOJA), y la IA solo acepta una fecha nueva
  si cita la frase exacta de la página donde aparece.
- **Hábitos**: anillos semanales al estilo del Apple Watch, rachas y un anillo
  de pasos diario que llega solo desde Salud del iPhone con un atajo.
- **Noticias**: cada mañana lee los RSS de varios periódicos y una IA elige y
  resume lo más relevante (titular, enlace y medio salen siempre del
  periódico, nunca de la IA), con un apartado de ciberseguridad e IA.
- **Suscripciones, proyectos y ajustes**: gasto al mes y al año, fichas de
  proyecto con enlaces y contactos, color y orden del menú compartidos entre
  dispositivos, sesiones abiertas y un **registro de errores** propio (del
  servidor, la IA, las integraciones y el navegador de cada dispositivo).

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/desktop-taskcenter.png" alt="Centro de tareas con subtareas"></td>
    <td width="50%"><img src="docs/screenshots/desktop-taskboard.png" alt="Tablero: kanban con subtareas"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Centro de tareas</b>: las subtareas se despliegan bajo cada tarea</sub></td>
    <td align="center"><sub><b>Tablero</b>: arrastrar y soltar entre columnas</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/desktop-habits.png" alt="Hábitos y pasos"></td>
    <td><img src="docs/screenshots/desktop-grades.png" alt="Notas con la nota necesaria para aprobar"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Hábitos</b>: anillos semanales y pasos diarios desde Salud</sub></td>
    <td align="center"><sub><b>Notas</b>: lo que necesitas en el último examen</sub></td>
  </tr>
</table>

### En el iPhone

<p align="center">
  <img src="docs/screenshots/mobile-home.png" alt="Inicio en el iPhone, con la barra de cristal" width="19%">
  <img src="docs/screenshots/mobile-taskcenter.png" alt="Centro de tareas con subtareas" width="19%">
  <img src="docs/screenshots/mobile-notices.png" alt="Aviso con el plan de la mañana" width="19%">
  <img src="docs/screenshots/mobile-habits.png" alt="Anillos de hábitos y pasos" width="19%">
  <img src="docs/screenshots/mobile-news.png" alt="Resumen de noticias del día" width="19%">
</p>

## Arquitectura

```mermaid
flowchart LR
    subgraph clients[" "]
        direction TB
        pwa["📱 PWA<br/>iPhone · iPad · portátil"]
        tg["💬 Telegram"]
        sc["⌚ Atajo de iOS<br/>(pasos del día)"]
    end

    subgraph vercel["Vercel"]
        direction TB
        mw["Routing Middleware<br/>(portero del login)"]
        web["Web de React"]
        api["Función FastAPI<br/>Dublín"]
    end

    subgraph supa["Supabase · Irlanda"]
        direction TB
        db[("PostgreSQL")]
        cron["pg_cron<br/>cada 10 min"]
    end

    subgraph ext["Servicios externos"]
        direction TB
        llm["Groq ⇄ Gemini<br/>(en cadena)"]
        cal["iCloud CalDAV"]
        feeds["iCal de Moodle · RSS<br/>BOE · BOJA"]
    end

    pwa --> mw --> web
    pwa -- "/api" --> api
    tg -- webhook --> api
    sc -- pasos --> api
    cron -- tick --> api
    api <--> db
    api --> llm
    api --> cal
    api --> feeds
    api -. "Web Push" .-> pwa
```

La API, el asistente de la web y el bot de Telegram llaman a **la misma capa
de servicios**: un cambio hecho a mano, por la IA o desde Telegram se
comporta igual.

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
  petición a petición, así que el botón de actualizar nunca deja sin resumen
  la mañana siguiente.
- **Seguridad para una app de un solo usuario abierta a internet.** Un
  "portero" (Routing Middleware de Vercel) no entrega la interfaz a quien no
  tenga una cookie firmada; sesiones en el servidor que se pueden cerrar de
  verdad ("cerrar las demás sesiones"); límite de intentos de contraseña
  guardado en la BD y contado de golpe, para que los intentos simultáneos no
  se cuelen; aviso al entrar desde un dispositivo nuevo; CSP estricta y
  cabeceras de seguridad. Auditada en busca de fallos y de seguridad en
  diciembre de 2026.
- **La IA no puede inventarse lo importante.** Titular, enlace y medio de
  cada noticia salen siempre del periódico; las fechas de las becas solo
  valen si la IA cita la frase de la página oficial donde aparecen.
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
  del teclado. Animaciones con muelles sin rebote, deslizar para completar o
  borrar, ordenar manteniendo pulsado, ruedas de fecha como las de iOS,
  `prefers-reduced-motion`, deshacer al completar y al borrar, y muchos
  arreglos para rarezas de iOS 26 y iPadOS (explicados en
  [`CLAUDE.md`](CLAUDE.md)).
- **Probada en cada push.** GitHub Actions pasa los tests del backend (pytest,
  BD temporal e IA falsa), compila la web con la comprobación de tipos y
  ejecuta pruebas de la interfaz con Playwright en tamaño escritorio y móvil.

## Tecnologías

| Capa | Tecnologías |
|---|---|
| Web | Vite · React 19 · TypeScript · Tailwind CSS v4 · TanStack Query · Zustand · dnd-kit · Motion |
| Servidor | FastAPI · SQLModel · PostgreSQL (SQLite en local) · caldav · pywebpush |
| IA | Cliente compatible con OpenAI para Groq y Gemini · Whisper (notas de voz) |
| Infraestructura | Vercel (web estática, función de Python, Routing Middleware) · Supabase (Postgres, `pg_cron`) |
| Integraciones | API de bots de Telegram · iCloud CalDAV · iCal de Moodle · RSS · datos abiertos del BOE · Web Push |
| Pruebas | pytest · Playwright · GitHub Actions |

```
frontend/       la web de React (PWA)
backend/        app de FastAPI: API, servicios, asistente de IA e integraciones
api/            entrada de Vercel (sirve el backend como función serverless)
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

Tests:

```bash
cd backend && python -m pytest -q    # servidor
npm --prefix frontend run e2e        # pruebas de la interfaz (Playwright)
```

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
