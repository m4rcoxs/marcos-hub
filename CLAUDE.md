# Marcos HUB — contexto para Claude

Hub personal de Marcos: web instalable (PWA) que usa en iPhone, iPad y un
portátil Windows. Diseño al estilo Apple. Lo central es un asistente con IA
que también le habla por Telegram (check-ins diarios de mañana y noche).

Marcos no es programador de oficio: escríbele en español, con pasos concretos
(dónde pulsar, qué pegar) y sin jerga. Suele mandar capturas de pantalla.
Nunca le pidas que pegue secretos en el chat: van en Vercel o en `backend/.env`.

## Estado del proyecto (desde el 24 de octubre de 2026)

**Terminado y en semanas de prueba.** Todo lo que Marcos planteó está hecho
y le gusta tal como está: "no lo vamos a tocar". Durante unas semanas lo usa
en el día a día **antes de hacer correcciones o implementaciones**:

- No propongas secciones, mejoras ni refactorizaciones por tu cuenta. Si
  Marcos trae algo (normalmente con una captura: algo que le molesta, le
  falta o no usa), arréglalo con el cambio más pequeño que lo resuelva.
- Ideas que ya rechazó: memoria de la IA sobre él, avisos proactivos,
  fotos por Telegram, buscador Ctrl+K, aviso de cobro de
  suscripciones, copia de seguridad semanal y plan de estudio antes de
  exámenes (como sección aparte; lo que sí pidió es que el mensaje de la
  mañana le proponga qué adelantar). No las vuelvas a ofrecer tal cual.
- **Balance de las semanas de prueba (7 de diciembre de 2026):** cada vez lo
  usaba menos. Ignoraba los mensajes de Telegram (muchos y de dos en dos: le
  abrumaban; y el de la mañana decía siempre "hoy no tienes nada"), no
  marcaba la energía y los hábitos los usó una semana. Las noticias le
  gustan pero entra cuando se acuerda (los titulares siguen solo con el
  botón: no quiere alargar el mensaje). Se cambió: **un solo mensaje al
  día** (el de la mañana, con un plan; por la noche solo el resumen del
  domingo), fuera la energía, y de hábitos solo el sueño (a mano: no tiene
  nada que se lo registre) y 10.000 pasos (automático desde Salud). Ese
  mismo día pidió además que los avisos vengan de la propia web (con un
  panel donde estén todos) en vez de Telegram, un anillo con los pasos de
  cada día y un historial de las semanas de hábitos (al probarlo, el
  historial le sobró: cambia de semana con las flechas o deslizando). Si
  vuelve a decir que no lo usa, menos es más: quita antes de añadir.
- **Pendiente, solo cuando Marcos lo diga** (lo apuntó el 14 de diciembre
  de 2026: "no hacerlo ahora mismo"): asignaturas por curso académico, sus
  documentos en Google Drive y un mapa de todo lo que estudia. Todo el plan,
  con lo ya comprobado y las preguntas que hacerle antes, está en
  `docs/plan-asignaturas.md`. No lo empieces por tu cuenta.
- Lo que puede romperse solo, sin que nadie toque nada: un modelo de Groq o
  Gemini retirado o con otros límites (el asistente deja de contestar, o los
  audios dan error: se cambia `GROQ_MODEL` o `GROQ_TRANSCRIBE_MODEL` en Vercel), un medio que cambia la dirección de su RSS
  (ese medio deja de salir), la contraseña de app de iCloud que deja de
  valer (el calendario no se actualiza) o el atajo de pasos del iPhone que
  deja de ejecutarse (el anillo de pasos no avanza; se vuelve a crear con
  los pasos de `/api/health/steps`). En ningún caso se pierden datos.

**Es un proyecto personal, de un solo usuario** (una `APP_PASSWORD`, un chat
de Telegram, un calendario de iCloud, datos sin dueño). El 14 de diciembre
de 2026 se planteó abrirlo a amigos (cuentas con Firebase, datos por
persona) y Marcos decidió que no: el HUB es suyo, y lo que sea para más
gente irá en proyectos nuevos. No propongas multicuentas. Queda la rama
**`migraciones`** (Alembic en vez de `SCHEMA_VERSION`; la de producción se
"adopta" sin tocar sus datos), sin usar: si algún día se usa, actualízala
antes con `main`.

## Producción

- Web: https://marcos-hub-rho.vercel.app (proyecto de Vercel, plan Hobby).
  La función del servidor corre en Dublín (`"regions": ["dub1"]` en
  `vercel.json`), junto a la base de datos (Supabase en `eu-west-1`,
  Irlanda): antes iba en Washington y cada consulta cruzaba el Atlántico.
  Si algún día se mueve la base de datos, mueve también esto.
- Repo público (portfolio, desde el 7 de diciembre de 2026): github.com/m4rcoxs/marcos-hub. Rama `main` = producción:
  cada push despliega. **Subes tú los cambios** (lo pidió Marcos el 14 de
  diciembre de 2026; antes los subía él): cuando algo está terminado y
  probado (tests, build y pruebas de la interfaz si toca la web), commit y
  `git push` a `main`, y se lo dices.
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
- Campus Virtual de la UMA (Moodle): su calendario exportado (`CAMPUS_ICAL_URL`,
  lleva una clave de Marcos) trae solas las entregas (ver Modelo de datos).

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
- **Registro de errores** (`errorlog`; `app/services/error_service.py`,
  Ajustes → Errores en `Settings/ErrorsSection.tsx`; lo pidió Marcos para
  arreglar fallos cuando pasan: Vercel Hobby solo guarda sus registros una
  hora). Entra todo `log.warning`/`log.error` de los loggers `app.*`
  (`ErrorLogHandler` en `main.py`: periódicos, IA, iCloud, Telegram…), los
  fallos sin capturar de cualquier ruta (`exception_handler` en `main.py`,
  con la traza) y los de la web en cada dispositivo (`lib/reportError.ts`:
  `error`, `unhandledrejection` y `ErrorBoundary` → `/api/errors/report`).
  Los repetidos son una fila con `count` (huella sin números); ✓ o deslizar
  a la derecha lo marca resuelto (con deshacer) y reaparece si vuelve a
  pasar; a los 30 días sin repetirse se borra. `scrub()` quita las claves
  de la configuración y las contraseñas de URLs antes de guardar: si
  añades un secreto nuevo, ponlo en `SECRET_FIELDS`. Usa `log.warning`
  en lo nuevo que falle por algo de fuera, así sale ahí; para que un logger
  nuevo tenga un nombre claro, añádelo a `AREAS`.
- `app/auth.py` — login de un solo usuario (`APP_PASSWORD` + cookie firmada).
  Publicada sin contraseña, la API responde 503. Más de 10 intentos en el
  cuarto de hora en curso desde una IP → 429 (cada intento se cuenta con
  `kv_incr` ANTES de mirar la contraseña, así también cuentan los que llegan
  a la vez; entrar bien pone la cuenta a cero).
  **Sesiones** (tabla `authsession`, desde diciembre de 2026, tras la
  auditoría de seguridad que pidió Marcos: un amigo vio la interfaz vacía
  engañando al navegador): la cookie `hub_session` es `<caduca>.<id>.<firma>`
  y cada petición mira que esa sesión siga abierta, así que salir o
  "Cerrar las demás sesiones" (Ajustes → Sesiones) la anulan de verdad. La
  firma usa `SESSION_SECRET` + `APP_PASSWORD` (cambiar cualquiera cierra
  todas). Otra cookie, `hub_device` (2 años), reconoce el navegador: si entra
  uno que nunca había entrado, sale un aviso `login` en la campana (y al
  móvil) con dispositivo y ciudad (cabeceras de Vercel).
- **Portero** (`middleware.ts` en la raíz; Routing Middleware de Vercel; el
  `package.json` de la raíz solo está para que Vercel lo encuentre): sin una
  cookie bien firmada, toda página de la app redirige a `/login.html`
  (`public/login.html` + `login.js`, sin nada de React: quien no ha entrado
  no descarga la interfaz). Firma igual que `auth.py`: si cambia una, cambia
  la otra. No mira la BD (sesión cerrada pero bien firmada pasa y la app
  pide la contraseña con `Login.tsx`). Ante cualquier error deja pasar: los
  datos siguen protegidos por la API. `/assets/` no pasa por él (nombres
  imposibles de adivinar sin la app). Lo que se entrega sin sesión va en
  `PUBLIC` con su nombre **exacto** (un archivo nuevo que haga falta antes de
  entrar se añade ahí): una dirección inventada acaba en `index.html`, así
  que dejar pasar "lo que empiece por `login.`" entregaba la app con
  `/login.x`. Por lo mismo `vercel.json` no manda `/icons/` a `index.html`
  (un icono que no existe da 404). `login.js` solo vuelve a direcciones de
  la propia web (`?next=`, comparando el `origin` ya interpretado: un
  tabulador en `/<tab>/otra-web` engañaba a la expresión regular). En local
  (Vite) no hay portero.
- **Cabeceras de seguridad** en `vercel.json` (CSP, `X-Frame-Options`,
  `nosniff`, `Referrer-Policy`, `Permissions-Policy`). La CSP no deja
  ejecutar código escrito dentro del HTML: por eso el tema va en
  `public/theme.js`. Si añades un script, una fuente, imágenes o llamadas a
  otra web, añádelo a la CSP o el navegador lo bloqueará (en producción;
  en local no hay CSP). El micrófono y la cámara están desactivados ahí.
- Nombres y títulos van con `Name`/`Title` de `app/schemas.py` (recortados y
  nunca vacíos): úsalos en los modelos nuevos de la API.
- `app/db.py` — motor SQLite (local) o Postgres (producción). `init_db()` corre
  en cada arranque en frío y se salta todo si `SCHEMA_VERSION` coincide con la
  guardada. **Si añades una tabla o columna, sube `SCHEMA_VERSION`** y, para
  columnas en tablas existentes, añádelas en `_add_missing_columns`.
- `app/services/` — lógica de tareas, calendario, escolar, suscripciones y
  noticias (la usan la API y la IA).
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
  pulsarlas en el calendario; en "Próximos" llevan su barra de color y un
  círculo para completarlas, y las vencidas quedan arriba en rojo.
- **"Añadir tarea" escrito como se habla** (lo pidió Marcos el 14 de
  diciembre de 2026: apunta a mano y quería que la IA trabajara dentro de la
  app): si lo escrito parece llevar un día o una hora (`looksDated` en
  `useTasks.ts`: "el lunes", "mañana", "el 20", "23:59"…), en vez de crearlo
  tal cual va a `POST /api/tasks/quick` (`services/quick_task.py`): la IA
  saca el título y si es una **entrega** (entregar, examen, vence… →
  `due_date` y `due_time`) o algo para **hacer** ese día (`planned_date`).
  Lo que devuelve se comprueba (fechas pasadas o mal escritas fuera; nunca
  inventa) y, sin IA o si falla, se apunta el texto tal cual. Un aviso dice
  lo entendido ("Entrega: lun 21 dic, 23:59"), porque una entrega no sale en
  la lista de Tareas. Mientras espera, el campo dice "Apuntando…". Sin fecha
  escrita va directo, sin esperar a la IA; las subtareas nunca pasan por aquí.
- **Escolar → Centro de tareas** (`components/TaskCenter/TaskCenter.tsx`,
  `/tareas`; lo dibujó Marcos en el iPad en diciembre de 2026): las mismas
  tareas de la tarjeta "Tareas" (sin entregas), cada una con **subtareas**
  (`task.parent_id`; un solo nivel y nunca en entregas) que se despliegan
  tocando el título o la flecha (las abiertas se recuerdan en
  `localStorage`, `hub-open-tasks`). Reglas en `task_service.py`: completar
  la tarea completa sus subtareas (misma hora, así "Deshacer" solo recupera
  esas); marcar la última subtarea completa la tarea (aviso con deshacer);
  recuperar una subtarea recupera la tarea; borrar la tarea borra sus
  subtareas (deshacer las recrea). `GET /api/tasks` trae las pendientes con
  sus subtareas, también las hechas (salen tachadas); `useTasks()` se
  queda solo con las tareas principales y `useAllTasks()` lo trae todo.
  Fuera de la web (IA, check-ins, Telegram) solo cuentan las tareas
  principales (`list_tasks(subtasks=False)`). En Inicio (lo pidió
  Marcos) y en el Tablero, "› 1 de 2 subtareas" las despliega; en Inicio,
  como aquí, tocar el título también, y así se añade la primera.
  **Sin tarjeta** (Marcos: "sin fondo gris", como su dibujo): todo va sobre
  el fondo de la página (`plain` en `AddTask` y `TodoItem`: filas `bg-bg`,
  título más grande) y bajo cada título "› 1 de 2 subtareas" despliega.
  El "+" de "Añadir tarea" y "Añadir subtarea" (`PlusButton` de
  `AddTask.tsx`) apunta lo escrito; vacío, enfoca el campo (lo pidió para
  el móvil, donde no pulsaba Intro).
- **Escolar → Tablero** (`components/TaskBoard/TaskBoard.tsx`, `/tablero`;
  antes se llamaba Centro de tareas): kanban
  con las MISMAS tareas de la tarjeta "Tareas" (sin entregas; Marcos no las
  quiere ahí). Columnas: Tareas, En progreso (`task.in_progress`) y Hecho =
  completadas **hoy** (filtro en el cliente con `useToday`, que cambia a las
  00:00: no se borra nada, siguen guardadas como completadas). Hubo una
  sección "Tareas completadas" con todo el historial: Marcos la quitó en
  diciembre de 2026 porque nunca la usaba (la API, `?archived=true`, sigue
  igual; para recuperar una tarea antigua, se hace a mano). Mover a
  Hecho = completar (con deshacer); sacar de Hecho = recuperar. Todo pasa por
  `stage` en `useTasks.ts`. Tres columnas si caben (container query
  `@2xl` sobre el sitio disponible); si no, una debajo de otra (Marcos no
  quiso pestañas en el móvil). **Mismo aspecto que la lista de Inicio**
  (filas limpias como `TodoItem`, sin fondos de color: lo pidió Marcos por
  coherencia). Se ordena arrastrando dentro de cada columna y entre ellas
  (dnd-kit sortable por columna + `DragOverlay`; mientras se arrastra a otra
  columna, `preview` la dibuja allí; en táctil, mantener pulsado). Al cambiar
  de columna se guarda también su sitio (`prevId`/`nextId` en `stage`). Hecho
  va siempre por hora. Tocar el título abre su menú; deslizar, como en la
  lista. En Inicio, las tareas en progreso lo indican bajo el título.
  Una tarea con subtareas las despliega con "› 1 de 2 subtareas" (lo pidió
  Marcos: "ni se puede desplegar"), con las mismas piezas que el Centro de
  tareas (`TaskCenter/Subtasks.tsx`, y las mismas abiertas en los dos); se
  marcan allí mismo, pero la tarjeta que se mueve de columna es la tarea
  (las subtareas no son tarjetas sueltas). Sin subtareas, solo el título.
  En Hecho no se despliegan.
- **Entregas del Campus Virtual** (`app/services/campus_service.py`; lo pidió
  Marcos en diciembre de 2026: estudia en la Universidad de Málaga, que usa
  Moodle, no Classroom): el cron (y la web al abrirse) lee cada 3 horas el
  calendario exportado del campus; Ajustes → Conexiones → Campus Virtual
  lo lee ya. Moodle no dice el tipo de evento: `deadline_title` se queda
  con los títulos que acaban en "vence", "cierra", "is due", "closes"… (o
  empiezan por "Vencimiento de", "Fecha límite"…) y cada uno entra como
  una **entrega normal** (con notas "Campus Virtual · curso" y su hora en
  `task.due_time`, "23:59": sale como "Hasta las 23:59" en "Próximos", en
  el día del calendario, en su menú y en el plan de la mañana; lo pidió
  Marcos en diciembre de 2026; lo que vence a las 00:00 cuenta para el día
  antes). Las creadas antes llevaban la hora en las notas: la siguiente
  lectura se la pone y la quita de ahí. Cada evento
  se recuerda en `kv` (`campus.seen`, por su UID): lo que Marcos completa,
  borra o mueve no se pisa; solo si el profesor cambia la fecha se mueve
  una entrega sin completar. Lo ya pasado la primera vez no se crea. Los
  errores no enseñan el enlace (`_friendly`, y está en `SECRET_FIELDS`).
  Si un día no entra algo que debería, mirar el título que trae en el .ics.
- **Escolar → Notas** (`subject`, `exam`): asignaturas plegables con exámenes;
  nota final por media o ponderada (pesos en %), calculada en el servidor con
  lo ya calificado ("Hasta ahora"). Si solo queda **un** examen sin nota, el
  servidor calcula `needed_to_pass` (lo que hay que sacar para el 5) y la
  interfaz lo pinta en gris dentro de su casilla, con una frase debajo.
  Los exámenes de Notas no tienen fecha: sus fechas están en el Calendario
  de Apple (eventos con "examen", "parcial" o "recuperación" en el título).
- **Suscripciones** (`subscription`): una sola lista siempre abierta; cada una
  con precio en euros por mes o por año. Arriba, el gasto total al mes y al año
  (lo calcula el servidor; cada ruta devuelve la lista entera con los totales).
- **Hábitos** (`habit`, `habitcheck`; `app/services/habit_service.py`,
  `components/Habits/HabitsView.tsx`): cada hábito es un anillo estilo
  Actividad del Apple Watch que se cierra al cumplirlo `goal` días de la
  semana (de lunes a domingo; se navega por semanas). Un día cumplido = una
  fila en `habitcheck`; no se marcan días futuros. Racha = días seguidos hasta
  hoy (o hasta ayer si hoy aún no). La primera vez se crean los de `DEFAULTS`
  (Dormir más de 8 horas y 10.000 pasos); si Marcos los borra no vuelven.
  **Estudiar** se marca solo: completar cualquier tarea (web, IA o
  Telegram) marca hoy el hábito cuyo nombre lleva "estudi" (si no hay, se
  crea, como el de pasos); deshacer lo desmarca solo si no queda ninguna
  tarea completada hoy (`mark_study`, `_sync_study_habit` en `task_service.py`).
  `ask` dice en qué check-in de Telegram se pregunta cada hábito (el sueño,
  por la mañana) o `health`: no se pregunta, lo marca un **atajo del iPhone**
  (app Atajos, cada noche) que lee los pasos del día en Salud y los manda a
  `POST /api/health/steps` (`Authorization: Bearer <HEALTH_SECRET>`, cuerpo
  `{"steps": n}`; sin `HEALTH_SECRET` en Vercel, la ruta da 404). Con
  `STEPS_GOAL` (10.000) o más se marca el de `ask=health` (si no hay, se
  crea); nunca desmarca. Además, los pasos de cada día se guardan en
  `stepday` (el mayor que llega: el atajo corre varias veces al día) y la
  web los enseña en la tarjeta "Pasos" (`StepsCard`: un anillo grande con
  la cantidad del día elegido y uno pequeño por cada día de la semana; lo
  pidió Marcos, no le bastaba con "hecho o no"). Una web no puede leer
  Salud: por eso el atajo. La
  energía (`mood`) se quitó en diciembre de 2026 porque Marcos no la marcaba:
  la tabla sigue con sus datos, pero nada la pregunta ni la enseña. Las
  rutas aceptan `?week=` y devuelven esa semana entera; borrar devuelve el
  hábito con todos sus días para que "Deshacer" lo recree igual. Las
  semanas anteriores se ven con las flechas de arriba o **deslizando a los
  lados** en el móvil y el iPad (`useWeekSwipe`: a la derecha, la anterior;
  la actual no tiene siguiente). En la lista de hábitos (`data-no-week-swipe`)
  no cambia de semana, que allí deslizar es borrar. Hubo una tarjeta
  "Historial" con todas las semanas: Marcos la quitó por innecesaria.
- **Avisos** (`notice`, `pushsubscription`; `app/services/notify_service.py`,
  `components/Notices/NoticeBell.tsx`): el plan de la mañana y el resumen
  del domingo (`run_due` en `checkin.py`, que llama el cron) se guardan
  como avisos y llegan al móvil como **notificación de la web** (Web Push,
  con `pywebpush`; en el iPhone solo con el HUB añadido a la pantalla de
  inicio). Una campana en la cabecera con los sin leer abre el panel con
  todos; no caducan: se quedan hasta que Marcos quita cada uno con su ✓
  (arriba a la derecha) o deslizándolo, con "Deshacer" (`/api/notices/restore`
  lo recrea sin volver a mandarlo). Bajo el plan de hoy van los botones de
  los hábitos de la mañana (el sueño). Cada dispositivo se activa en
  **Ajustes → Avisos** (un interruptor, `PushSection`; pedir permiso exige
  un toque), no en el panel; al activarlo llega un primer aviso de prueba.
  Las claves VAPID se crean solas y se guardan en `kv` (`push.vapid`): no
  hay nada que configurar en Vercel. Un dispositivo que responde 404/410 se
  olvida. Tocar la notificación abre la app con `?avisos` (o, si ya está
  abierta, el service worker le manda `open-notices`) y se abre el panel.
  `public/sw.js` **solo** atiende los avisos: no le añadas caché ni
  `fetch`, o los despliegues dejarían versiones viejas en el móvil.
  Mientras ningún dispositivo tenga los avisos activados, el aviso sale
  también por Telegram (como antes), para que no se pierda.
- **Noticias** (`app/services/news_service.py`): a la hora del check-in de la
  mañana, el cron lee los RSS de `FEEDS` (España, Economía, Tecnología,
  Deportes; últimas 24 h, 6 por medio), Gemini elige 6 (si devuelve menos, se completan con
  las más recientes de cada tema: hubo días con solo 4) y escribe el resumen (una sola
  llamada al día) y se guarda en `kv` (`news.digest`). Titular, enlace y medio
  salen siempre del periódico, nunca de la IA; sin IA se eligen las más
  recientes de cada tema. **Aparte**, un bloque "Ciberseguridad e IA" (su
  campo; lo pidió Marcos), en `field` del resumen: una noticia de cada medio
  de `FIELD_FEEDS`, en la misma llamada a la IA y con resumen en español:
  la última de Una al Día (de Hispasec; si es de los últimos 3 días), una de
  The Hacker News y una de The Decoder (IA; la elegí yo porque Marcos lo dejó
  a mi elección). Si uno de estos dos no tiene nada en 24 h (pasa los fines
  de semana), valen las de 3 días. Una al Día a veces pasa semanas sin
  publicar: entonces el bloque sale sin ella, no es un fallo. Los dos últimos están en inglés y su titular se queda en
  inglés. En la web va en su propio grupo, debajo de "Actualidad"; en
  `/noticias`, tras los titulares; Inicio no lo enseña.
  En Telegram los titulares salen **solo** con el botón
  "📰 Noticias" (`/noticias`), no en el check-in. Si el cron falla, `GET /api/news` lo prepara al abrir la sección.
  **Botón de actualizar** (↻ arriba a la derecha en Noticias; lo pidió
  Marcos): `POST /api/news/refresh` rehace el resumen. Lleva en pequeño
  cuántas veces quedan (`refreshes_left`): Gemini gratis da unas 20
  consultas al día (`GEMINI_DAILY_LIMIT`) y su día empieza a las 9:00 de
  España (medianoche de California), pero el resumen de la mañana se hace a
  las 8:30, con el cupo del día anterior: se le guarda una consulta y otras
  2 de reserva (`SPARE`). Google no dice cuántas quedan: se cuenta cada
  petición a Gemini (también las del chat cuando Groq falla) en `kv`
  (`gemini.usage`, `app/services/ai_quota.py`), y un 429 "PerDay" de
  Gemini lo pone a 0. Con 0, el botón solo dice cuándo vuelve a haber.
  **Fotos** (lo pidió Marcos en diciembre de 2026: "demasiado texto"): cada
  noticia guarda la foto que manda su medio (`_image` en `news_service.py`:
  `media:content`, `media:thumbnail`, `enclosure` o el primer `<img>` del
  texto; solo https). En Noticias la primera va grande encima y las demás
  pequeñas a la derecha (`News/NewsPhoto.tsx`: sin `Referer` y, si no carga,
  desaparece sin dejar hueco). En Inicio no (Marcos la probó y prefirió el
  widget solo con el titular). Por eso la
  CSP de `vercel.json` deja `img-src https:`. Los resúmenes guardados antes
  no tienen foto: salen como siempre.
  En Inicio, un widget enseña el primer titular y lleva a Noticias (antes
  había una lista de 3, "Titulares de hoy"; se quitó con el rediseño).
  Marcos decidió no "reestructurar" más: Noticias sigue como sección propia.
- **Asistente** (web y Telegram, mismas herramientas en `app/agent/tools.py`):
  tareas y entregas, consultar el calendario, suscripciones (añadir, cambiar,
  borrar), apuntar notas de exámenes (`add_grade` busca la asignatura sin
  tildes y la crea si no existe), hábitos (`log_habit` busca el hábito por
  un trozo del nombre; el contexto lleva los de hoy) y titulares del día (`news_headlines`: solo
  titulares). Si Marcos **menciona** algo pendiente ("tengo que…", "tengo
  una entrega el lunes"), la IA lo apunta sola sin que lo pida (lo pidió
  él): con fecha de entrega → entrega (`due_date`); si no, tarea; sin
  duplicar lo que ya está y diciéndole qué ha apuntado. Tono pedido por Marcos: amigo cercano que personaliza (días que
  faltan, propone cuándo hacer las cosas), 2-4 frases, **texto plano** (la web
  y Telegram no pintan markdown) y fechas como una persona ("el sábado 18").
  El contexto lleva fechas legibles (`human_day` en `prompts.py`) y `tidy()` en
  `runner.py` limpia negritas y fechas ISO por si el modelo se las salta.
- **Telegram**: ya **no manda nada por su cuenta** (los automáticos son
  Avisos, ver arriba; solo salen también por aquí si ningún dispositivo los
  ha activado). Queda para hablar con el asistente, audios y los comandos.
  **Un solo aviso automático al día** (Marcos se agobiaba con más): el de
  la mañana. Por la noche solo sale algo el domingo, el resumen semanal
  (`kind_for` devuelve None las demás noches). El de la
  mañana es un **plan del día** (`gather` e `INSTRUCTION["morning"]` en
  `checkin.py`): además de lo de hoy y mañana, ve los exámenes (del
  calendario) y entregas de los próximos `AHEAD_DAYS` (14), cómo va en cada
  asignatura (`grade_lines`: media y nota que necesita) y hasta 5 tareas sin
  fecha, y le propone qué adelantar hoy, cuánto rato y por qué (días que
  faltan, examen o entrega, sus notas). Así deja de decir siempre "hoy no
  tienes nada". `/hoy` (check-in de mañana), `/resumen` (de noche),
  `/semana`, `/noticias` y `/tareas` (lo pendiente tal cual, entregas
  primero y vencidas en rojo; sin IA, así que no gasta cuota: `_tasks_reply`).
  La conversación guardada (`chatlog`) de hace más de 30 días se borra sola
  tras cada check-in automático (`prune_log`). **Notas de voz** (las pidió Marcos tras dar el
  proyecto por terminado): `handle_voice` descarga el audio, Whisper de Groq
  lo pasa a texto (`app/integrations/speech.py`, misma `GROQ_API_KEY`, en
  español, hasta 5 minutos) y se contesta como un mensaje escrito. En el
  historial va con "🎙️ " delante (el prompt de Telegram avisa a la IA de que
  puede haber palabras mal entendidas) y la respuesta empieza por
  «lo entendido», para que Marcos vea si algo se oyó mal. Telegram manda las
  notas como `.oga` y Groq solo acepta `.ogg`: `_download` las renombra. El de la mañana termina con el enlace a la web
  (`APP_URL`, por defecto la de producción) y `/noticias` también lo lleva tras
  los titulares; el de la noche no (Marcos: "ya es más largo"). El de la
  noche reconoce lo completado ese día. **El domingo por la noche** el check-in
  automático es el resumen semanal (`gather_week` en `checkin.py`): de lo hecho,
  solo entregas y exámenes (las demás tareas solo se cuentan); de lo que viene
  (hasta el domingo siguiente), exámenes, entregas y tareas planificadas. Hay botones fijos bajo el cuadro de escribir
  (`KEYBOARD`/`BUTTONS` en `telegram.py`, van en cada mensaje a Marcos) y el
  menú "/" de Telegram (`COMMANDS`; el cron lo registra con `setMyCommands`
  cuando cambia `COMMANDS_VERSION`). Cada check-in (`/hoy`, `/resumen` y
  los automáticos) lleva **pegados en el mismo mensaje** los **botones de
  hábitos** (`habit_prompt`) con una frase para tocarlos: por la mañana los de
  `ask=morning` (el sueño); por la noche los de `evening` (si hay). Nunca en
  un mensaje aparte (eso era lo de "de dos en dos"). Cada botón lleva
  `h:<id>:<día>`; al tocarlo se apunta, se pone el ✅ (`editMessageReplyMarkup`)
  y queda una nota en el historial para la IA. Los de energía de mensajes
  viejos (`m:…`) contestan "Ese botón ya no vale" y desaparecen. Los toques
  llegan como `callback_query`: el cron amplía una vez el webhook
  (`ensure_updates`). El resumen del domingo incluye anillos cerrados y rachas.
- **Inicio** (`components/Home/Home.tsx`; rediseño de diciembre de 2026):
  todo son **widgets** (clase `.widget` de `index.css`), como la pantalla de
  inicio del iPhone. Marcos probó antes una tira de 7 días con la agenda
  (volvió al mes: "tenía todo de un vistazo") y luego el mes con widgets al
  lado ("sigue exactamente igual"); eligió este. Widgets: la próxima
  entrega con su cuenta atrás (abre su menú), el mes entero
  (`<Calendar widget>`: siempre en Mes, sin selector de vista; en el móvil
  compacto, con un punto por entrega, y lo del día tocado debajo; "Ver día"
  lleva al calendario de Escolar), los anillos de la semana
  (`Habits/Rings.tsx`), el primer titular y las Tareas. Bajo la próxima
  entrega, **«¿Qué hago ahora?»** (`WhatNow`; lo pidió Marcos el 14 de
  diciembre de 2026: apenas habla con la IA, prefiere que trabaje dentro de
  la app): al tocarlo, `POST /api/now` pasa a la IA lo mismo que el plan de
  la mañana (`write("now")` e `INSTRUCTION["now"]` en `checkin.py`) y
  contesta en 1-2 frases qué hacer ya y cuánto rato; sin IA, lo primero que
  vence (`now_fallback`). Solo pregunta al tocarlo (no gasta cuota sola) y la
  respuesta se queda, con su hora, mientras la app está abierta. Quitó el de pasos;
  "Próximos" y el plan de hoy están en Escolar. En pantallas anchas, el mes
  a la izquierda.
- Menú lateral: áreas con apartados (`SECTIONS` en `components/Menu/Menu.tsx`).
  Los apartados se ven siempre (Marcos no quería desplegar Escolar): cuelgan
  del icono del área con unos hilos finos que se curvan hasta cada uno.
  Marcos reordena las
  áreas en Ajustes (`Settings/MenuOrder.tsx`); Inicio arriba y General abajo
  son fijos. **Escolar** (la página del área) muestra "Tu plan de hoy" (el
  aviso de la mañana de hoy, si hay: `Notices/TodayPlan.tsx`; Marcos no lo
  quiso en Inicio), "Próximos" y el calendario debajo: Marcos quitó de ahí
  la lista de tareas.
- **Barra de pestañas del móvil** (`components/TabBar/`, por debajo de 768
  px; pedida por Marcos en diciembre de 2026, "como la de WhatsApp"; al
  verla pidió el efecto Liquid Glass; ver **Cristal líquido** más abajo): cinco huecos, Inicio siempre en el centro.
  Los otros cuatro (por defecto IA, Noticias, Más y Ajustes) se eligen en
  Ajustes → Barra de abajo (`TabBarSettings.tsx`; elegir algo que ya está
  en otro hueco los cambia de sitio; "Más" no se puede quitar, que es por
  donde se llega al resto). Se guardan en las preferencias (`tab_bar`, se
  comprueban con `normalizeTabs`). "Más" abre un menú con lo que no está en
  la barra. En el móvil no hay botón del menú lateral y la barra del
  asistente solo sale al tocar "IA" (`open` en `chatStore.ts`), encima de
  la barra y con la página atenuada (también se atenúa con "Más" abierto);
  sin botón del menú, la cabecera no ocupa sitio en el móvil (su franja
  cruza la página sin recoger toques, `pointer-events-none`, salvo la
  campana: tapaba el ↻ de Noticias): la campana
  va arriba a la derecha, a la altura del título, **sin fondo** (Marcos no
  quiso un círculo) y se desplaza con la página; todo empieza por debajo
  de la franja de arriba (si no, la tapaba y la campana se cortaba)
  (en Noticias, el ↻ queda a la izquierda de la campana);
  sin conversación, el mismo toque
  enfoca el campo (`#chat-input`: si no, el iPhone no saca el teclado). La
  burbuja de la pestaña elegida se desliza de una a otra y se puede
  arrastrar con el dedo por la barra (al soltar se abre la de debajo), como
  en iOS; al arrastrarla se hace lupa (`GlassLens`). En el iPad y el portátil
  todo sigue como antes (`App.tsx` ni la descarga: `useMobile`).
- **Cristal líquido** (`components/GlassSurface/GlassSurface.tsx`; lo eligió
  Marcos el 29 de diciembre de 2026: reactbits.dev/components/glass-surface,
  en vez del hecho a mano con CSS). Es código **copiado** de React Bits (MIT +
  Commons Clause: se deja `LICENSE.md` al lado); no lo edites salvo lo marcado
  con "HUB:". Vuelve a dibujar en un lienzo lo que hay detrás y lo dobla con
  WebGL, así que no depende de `backdrop-filter: url()`, que Safari no tiene.
  Va con los valores de serie (con menos `tintOpacity` los titulares se
  mezclan con los nombres de las pestañas). Si detrás hay una foto cuyo
  medio no deja leerla (sin CORS), o no hay WebGL, se queda en un desenfoque
  normal: no es un fallo. Con "Reducir transparencia" se vuelve casi opaco
  (**este Windows lo tiene así**: para verlo como en el iPhone, emula
  `prefers-reduced-transparency: no-preference` por CDP). El toque llega a la
  vez a la burbuja y al botón: lo atiende el clic del botón, y `onChange` de
  `GlassLens` solo cuando se suelta en otra pestaña (si no, abriría dos veces).
- **El teclado del iPhone no encoge la página**: lo fijo abajo se queda
  detrás de él, y a veces el iPhone desplaza la página de más y lo fijo
  queda flotando a media pantalla (le pasó a la barra de pestañas).
  Mientras se escribe en el asistente, `useKeyboard()` de `ChatBar.tsx`
  (con `visualViewport`; la cuenta puede salir negativa y vale igual) lo
  coloca justo encima del teclado, y la barra de pestañas se aparta
  (`typing` en `chatStore.ts`).
- **Ayudas** (`aid`; `aid_service.py`, `aid_catalog.py`,
  `components/Aids/AidsView.tsx`, `/ayudas`; lo pidió Marcos el 11 de
  diciembre de 2026: becas, transporte y vivienda con plazo y descripción).
  **Solo la web** (sin asistente ni Telegram; hay un test). La primera vez
  se crea la lista de `DEFAULTS` (comprobada a mano en las webs oficiales:
  UMA, Ministerio, Junta, Renfe, Consorcio de Málaga); lo que Marcos borra
  no vuelve. Cada ayuda guarda su **último plazo conocido** (`opens`,
  `closes`; pueden ser del año pasado) y la web la coloca sola con
  `useToday`: Abiertas ahora (días que quedan, en rojo con 7 o menos), Se
  piden cuando quieras (`always_open`), Abren pronto y Esperando la próxima
  convocatoria ("Suele abrir en abril"; si solía abrir hace menos de 45
  días, va la primera: "Suele abrir por estas fechas"). Estado: Me
  interesa / Pedida / Concedida, o "No me toca" (van plegadas abajo).
  "Apuntar el plazo" crea una entrega (`task_id`) con la fecha de cierre.
  Filtro: Todas, Becas, Transporte y Otras (Vivienda va en Otras para que
  quepa en el móvil). **Revisión semanal** (`tick`, desde el cron, después
  de las noticias y si queda tiempo): cada ayuda con `watch_url` se lee
  cada 7 días; si la página no cambia (huella) no se gasta IA; si cambia,
  Gemini lee las fechas (como mucho `AI_PER_DAY` al día, y nunca la
  reserva de las noticias) y solo valen si **cita** una frase que está
  de verdad en la página y la fecha aparece en ella (las fechas nunca se
  inventan; una más antigua que la guardada se ignora). Además mira cada
  día los títulos del BOJA (su feed) y del BOE (su API de datos
  abiertos, hasta ayer) y cada semana los listados de becas de la UMA;
  con lo nuevo que parezca una ayuda, una vez por semana la IA propone
  hasta 3 con el perfil de Marcos (`aids.profile`, editable al final de
  la sección): salen en "Nuevas, por revisar" (`review`) para añadirlas
  o descartarlas. Los avisos (plazo nuevo, propuestas, "ya puedes pedir"
  para las que le interesan) se juntan en **un aviso al día** como mucho
  (`kind="aids"`, a partir de las 10:00). Lo que falla al leer una web se
  reintenta al día siguiente y queda en Errores (área "Ayudas"). Si un
  enlace deja de valer, se cambia a mano en `aid_catalog.py` o se borra
  la ayuda y se apunta otra con el "+".
- **Proyectos** (`project`; `project_service.py`,
  `components/Projects/ProjectsView.tsx`): **solo la web**, sin Telegram ni
  asistente (lo pidió Marcos; hay un test que lo comprueba). Cuadrícula de
  tarjetas (en curso primero, terminados atenuados) y una ficha por proyecto
  en `/proyectos/<id>`: nombre como título editable, estado (En curso / En
  pausa / Terminado), color, progreso 0-100 (la barra es el deslizador),
  enlace principal, descripción y "Enlaces y contacto" (`items` en JSON:
  enlaces, correos, teléfonos y datos, cada uno con su botón de abrir,
  escribir, llamar o copiar). Los enlaces solo pueden ser http(s): el
  servidor añade `https://` si falta y rechaza `javascript:` y demás
  (`safe_url`). Una línea añadida y dejada vacía se quita sola. En la
  tarjeta, el estado en una etiqueta: en curso azul, en pausa gris,
  terminado verde (lo eligió Marcos). **Solo en proyectos** el color puede
  ser también uno a mano (`#rrggbb`; círculo arcoíris de `ColorDots custom`
  → `ColorPicker.tsx`): se pinta con `colorAttrs()` de `lib/colors.ts`, que
  da las mismas `--tc*` que los cinco de siempre.
- **Cada sección tiene su dirección** (`/habitos`, `/tareas`, `/notas`…;
  `PATHS` en `lib/routes.ts`), sin librería de rutas: `setView` de
  `uiStore.ts` hace `pushState` y cambia el título de la pestaña, y
  `popstate` sigue a atrás/adelante. Al recargar se vuelve a la misma
  sección (lo pidió Marcos); una dirección que no existe pasa a `/`. En
  `vercel.json`, todo lo que no es `/api` ni un archivo sirve `index.html`.
  Una sección nueva necesita su entrada en `PATHS` y `TITLES`. Los proyectos
  van en `/proyectos/<id>` (`projectId` y `openProject` en `uiStore.ts`).
- **Preferencias compartidas** entre dispositivos (`/api/preferences`, en `kv`):
  color de la app (`accent`) y orden del menú (`menu_order`). Se copian en
  `localStorage` para pintar sin esperar al servidor (`hooks/usePreferences.ts`).
  El tema claro/oscuro es de cada dispositivo.

## Estilo de interfaz

**Secciones sin recuadro** (diciembre de 2026; Marcos: el Centro de tareas
sin fondo "queda mucho más clean"): las secciones de cada área (calendario,
Próximos, Tareas, titulares, hábitos, notas, suscripciones, noticias,
ayudas, columnas del Tablero, ficha de proyecto) usan `.section` en vez de
`.card`: van sobre el fondo de la página y lo de dentro pintado
`bg-surface` toma el color del fondo (los menús, `.popover`, no). `.card`
queda para las listas agrupadas de Ajustes y las tarjetas de proyectos.
En modo claro, el texto secundario y los separadores van algo más oscuros.

**Un color por área** (diciembre de 2026; Marcos quería "algo más de
color, sin saturar"): `color` de cada entrada de `SECTIONS` en `Menu.tsx`
(colores del sistema de iOS; Inicio usa el acento). Solo se ve en
`<AreaIcon>`, el icono en un cuadradito de color como en Ajustes del iPhone:
en el menú lateral, en "Más" de la barra de abajo, junto al título de cada
sección y en la cabecera de los widgets de Inicio. Los fondos siguen
neutros; no lo lleves a fondos ni textos. Un área nueva necesita su color.

Estilo Apple (usa la skill `apple-design` si está disponible): tokens de color
en `frontend/src/index.css` (`--color-*` y `[data-task-color]`). El acento
(`accent`) lo elige Marcos (`data-accent` en `<html>`); los **eventos de Apple
usan `event`, siempre azul**: no uses `accent` para eventos. Tarjetas
`.card`, controles segmentados tipo iOS, menús anclados a lo pulsado en vez de
ventanas modales, springs sin rebote, respeta `prefers-reduced-motion`. Marcos
rechazó una hoja modal genérica por "no ser estilo Apple": cuida estos detalles.
Comprueba siempre tamaño escritorio y móvil (375 px).

**Borrar siempre pide confirmación** con `useConfirmDelete()` de
`components/Popover.tsx`: aviso anclado a lo pulsado, "Eliminar" en rojo y
"Cancelar" por defecto. Es obligatorio en todo lo nuevo que se pueda borrar
(lo pidió Marcos); nunca `confirm()` del navegador ni "toca dos veces".
Además, completar y borrar se pueden **deshacer** unos segundos con
`showToast(mensaje, deshacer)` (`stores/toastStore.ts`; el aviso lleva un
círculo con la cuenta atrás y en el móvil se quita bajándolo con el dedo;
solo hay uno: si llega otro mientras se ve, se renueva en su sitio, que
antes salían dos a la vez al borrar seguido): borrar es definitivo
en el servidor, así que deshacer vuelve a crear lo borrado. Hazlo igual en lo nuevo.

**Deslizar en el móvil** con `useSwipeActions` + `<SwipeBackdrop>` de
`components/Swipe.tsx` (izquierda = pedir borrar con el mismo aviso; derecha
= completar, solo en tareas). Lo usan tareas, suscripciones, hábitos, líneas de proyectos y asignaturas
contraídas; los botones de borrar se mantienen siempre para el ordenador.
Pídelo igual en las listas nuevas.

Otros patrones de la interfaz: selectores con `components/Segmented.tsx`
(pastilla deslizante); las tareas se ordenan manteniendo pulsado; tocar una
entrega (calendario o "Próximos") abre su menú `EntregaMenu`; las secciones se
cargan con `lazy()` en `App.tsx` (añade así las nuevas) y las librerías van
en archivos aparte (`manualChunks` en `vite.config.ts`) para que tras cada
despliegue el móvil solo descargue el código del HUB. Lo de `/assets/`
(nombres con huella) se guarda un año (`immutable` en `vercel.json`): al
abrir la app no se vuelve a preguntar por cada archivo. La fuente Inter va
empaquetada (`@fontsource-variable/inter`, en `main.tsx`), no de Google
Fonts: aquella hoja frenaba el primer pintado. La cabecera del
calendario tiene dos filas fijas para que nada cambie de sitio entre vistas.

**Fechas**: pulsar el título del calendario ("Octubre de 2026") abre las
ruedas del iPhone (`DateWheels.tsx`: día, mes y año) para saltar lejos. Los
botones de fecha (`DateChip`) abren el selector del sistema **solo en
iPhone/iPad** (a Marcos le gusta el de iOS); en el resto, `DatePicker.tsx`,
un calendario al estilo de iOS (el de Windows le parecía feísimo) cuyo título
abre también las ruedas de mes y año. `required` quita "Borrar" (entregas).
Un menú que se abre desde dentro de otro (o de algo con `transform`) va con
`<Popover portal>`, pintado en `<body>`.

**Animaciones** (las eligió Marcos el 14 de diciembre de 2026 entre varias
de una demo: A2, B2, C1, D1 y E1; el resto se descartó): al abrir la app, la
sección aparece con un fundido; al cambiar de sección, fundido con una leve
subida (`motion.div` en `App.tsx`); los anillos se llenan uno detrás de otro
cuando se ven (`Rings.tsx`); las cifras cuentan desde cero (`CountUp.tsx`:
totales de Suscripciones y % de proyectos) a la vez que se llenan las barras;
al completar una tarea (`TodoItem`) el círculo se marca con la marca
dibujada y la fila se desvanece cerrando el hueco (sin tachar). Todo espera
a que se vaya la pantalla de carga (`useAppOpen` de `lib/motion.ts`, que
escucha el evento `hub:open` de `splash.js`): si no, pasaban debajo sin
verse. Curva `EASE` de `lib/motion.ts` (la de iOS) y sin movimiento con
"Reducir movimiento".

**Pantalla de carga** (diciembre de 2026; Marcos: "o ni aparece o se quita
antes de tiempo y no hay nada cargado"; le dio libertad, pidió algo animado
con el logo y un fondo chulo): está en `index.html`, **fuera de `#root`**
(React no la toca y no se reinicia al arrancar). Es «Estrellas», la que
eligió Marcos entre varias propuestas: `public/splash.js` (aparte por la
CSP) pinta en un `<canvas>` puntitos de colores esparcidos que giran
mientras carga; `hideSplash()` (`lib/splash.ts`) llama a
`hubSplash.finish()`, que espera a que la entrada se vea entera, los junta
en el icono y abre la app (sin `splash.js`, un fundido; con
`prefers-reduced-motion`, solo el icono que se ilumina). La
quita `SplashGate` (`App.tsx`, dentro del `Suspense`: la sección ya
descargada y `useIsFetching()` a 0), `Login` al salir, el aviso de "No se
puede conectar" o, como mucho, a los 12 s.

Si un cambio no se guarda, la web avisa sola (`MutationCache` en
`lib/queryClient.ts`): no hace falta un aviso de error en cada mutación. Sin
conexión, TanStack deja el cambio en espera y lo manda al volver.

Trampas ya vividas:
- Tras un despliegue, una pestaña abierta pide archivos de la versión
  anterior que ya no existen: `main.tsx` recarga sola con `vite:preloadError`
  y `ErrorBoundary` evita la pantalla en blanco. Por eso `vercel.json` no
  manda `/assets/` a `index.html` (un archivo que falta debe dar 404).
- En Vercel no hay canal en vivo: lo que cambian el asistente o Telegram se
  ve porque el chat refresca al acabar y la web repasa cada 30 s
  (`POLLED` en `useServerEvents.ts`; la web publicada ni abre `/api/events`,
  que solo existe en local). Una sección nueva que puedan tocar
  ellos va en esa lista y en `AI_TOUCHES` de `chatStore.ts`.
- La caché del calendario cubre 45 días hacia atrás (`SYNC_PAST`): con
  menos, la vista de mes se salía de la ventana e iba a iCloud en directo.
  La huella de lo descargado va en `kv` (`calendar.signature`, con sha256:
  el `hash()` de Python cambia en cada proceso): si no ha cambiado nada, no
  se reescribe la caché ni se le dice a la web que recargue.
- La app del iPhone puede seguir abierta de un día para otro: lo que dependa
  de "hoy" usa `useToday()` (cambia a las 00:00), no un `new Date()` guardado.
- **Sin zoom ni arrastre lateral** (Marcos: la página se descolocaba al
  pellizcar o al arrastrarla de lado): `user-scalable=no` en el viewport,
  `touch-action: pan-y` y `overflow-x: clip` en `html` (y `clip` en `body`:
  `hidden` lo convertiría en otra zona con scroll y rompería `scrollY` y lo
  `sticky`) y, porque Safari del iPhone no siempre respeta lo anterior,
  `main.tsx` frena `gesturestart`/`gesturechange`. Lo mismo en
  `login.html`. Los deslizamientos hechos a mano siguen igual; algo que
  deba desplazarse de lado necesitaría su propio `touch-action: pan-x`.
- **Las rejillas llevan `grid-cols-1`** en el móvil (Inicio, Hábitos, Centro
  de tareas, Proyectos): sin ella la columna mide lo que pida su contenido
  más ancho (la cabecera del calendario) y todas las tarjetas se salían
  unos píxeles por la derecha, recortadas por el `overflow-x: clip`
  ("está todo desplazado"). En el iPhone se nota más: su letra es más ancha.
- **iPad, app instalada**: se pinta debajo de la barra de la hora y iOS la
  difumina. La cabecera (`App.tsx`) es **opaca** (`bg-bg`, sin
  `backdrop-blur`: lo que pasaba por debajo se veía borroso y a Marcos no le
  gustaba) y empieza con el hueco `env(safe-area-inset-top)` (en el iPhone
  mide 0). Aun así iPadOS difuminaba la parte de arriba (el título "HUB",
  el botón del menú y la campana): busca, igual que Safari abajo (ver más
  abajo), un elemento **fijo, opaco y de ≥ 90 % del ancho** pegado arriba, y
  la cabecera no vale porque la barra lateral la parte. Por eso `App.tsx`
  lleva una franja `fixed inset-x-0 top-0 bg-bg` (z-[45]: bajo el menú
  abierto); no se la quites. Debe medir **más de 10 px**: en la app
  instalada mide al menos 12 (la barra de estado suele medir 0 para la web y,
  con solo eso, la franja no existía y seguía borroso).
- **Nada debe cambiar de tamaño al perder el foco**: el "Día" de "Añadir
  tarea" salía al enfocar el campo, y al pulsar otra cosa (la ✕ de otra
  tarea) se quitaba, la lista subía y el clic caía en otro sitio o cerraba
  el "¿Eliminar?" (se cierra si la página se desplaza). Ahora sale solo
  con algo escrito. Lo encontraron las pruebas de la interfaz.
- En pantallas táctiles `index.css` fuerza 16 px en todos los campos (si no,
  el iPhone hace zoom al escribir). Un campo con letra más grande (el nombre
  de un proyecto) necesita `data-large-text` o se verá pequeño en el móvil.
- **No uses el `drag` de Motion en filas que también ordena dnd-kit**: se
  quedaba con el gesto vertical, la fila se movía dos veces y quedaba
  descolocada (en el iPhone, asomando bajo el asistente). El deslizamiento
  (`Swipe.tsx`) va a mano con eventos de toque y solo si empieza en
  horizontal; ordenar usa `TouchSensor` con retardo (mantener pulsado).
- **Kanban con dnd-kit + `AnimatePresence`**: si una fila sale de una
  columna y vuelve antes de terminar de irse, React reaprovecha la saliente y
  dnd-kit da de baja la tarea al desmontarse la otra copia: deja de poder
  arrastrarse (fue el "no puedo mover en En progreso" de Marcos). Por eso en
  `TaskBoard.tsx` la tarea soltada se sujeta (`held`) hasta que llegan los
  datos y cada fila cambia de `key` al cambiar de columna (`keyOf`).
- Safari no recorta lo que se desplaza dentro de `overflow-hidden` +
  `rounded-*` si el contenedor no crea su propio contexto: añade `isolate`.
- La barra del asistente es fija con un fondo opaco hasta su borde superior;
  si algo asoma por debajo, busca primero elementos desplazados o con `z-index`.
- **Safari de iOS 26** (en el navegador) no pinta lo `fixed` detrás de su
  barra flotante de abajo: la rellena con el color del elemento fijo que
  encuentra a unos píxeles del borde (centro de la pantalla, ancho ≥ 90 %,
  `background-color` liso; los degradados no cuentan) y **atraviesa lo que
  tiene `pointer-events: none`**. Si no encuentra nada, se ve la página por
  debajo (las tareas asomaban bajo el asistente). Por eso `ChatBar.tsx` lleva
  abajo una franja `pointer-events-auto bg-bg` (en el móvil la lleva
  `TabBar.tsx`, solo en el navegador: en la app instalada no hay barra de
  Safari y el contenido pasa bajo el cristal hasta abajo); no se la quites. Alargar un
  fondo hacia abajo no sirve: Safari lo recorta.
- **App instalada en iOS 26**: con `apple-mobile-web-app-status-bar-style`
  `black-translucent`, iOS pone un difuminado sobre la parte de arriba que no
  se quita con CSS. Por eso `index.html` no lleva esa etiqueta (barra de la
  hora opaca, del color de `theme-color`, que `applyTheme` ajusta al tema).
  iOS la lee al añadir la app: tras cambiarla hay que quitar el icono y
  volver a añadirlo a la pantalla de inicio.

## Cómo trabajar aquí

- Tests del backend: `cd backend && .venv\Scripts\python -m pytest -q` (BD temporal, LLM falso).
- Frontend: `npm --prefix frontend run build` (incluye el typecheck).
- **Pruebas de la interfaz** (Playwright, `frontend/e2e/`; las pidió Marcos
  en diciembre de 2026): `npm --prefix frontend run e2e` (unos 2-3 min).
  Arrancan solas su propio backend (BD nueva, sin contraseña) y Vite en los
  puertos 8020 y 5193, y usan la web como Marcos a 1280 px y en móvil (el
  Edge instalado; en GitHub, Chromium). Esperan a que se vaya la pantalla
  de carga (`#splash`), que tapa la página unos segundos. Si cambias algo
  que ellas usan (textos de botones, "Añadir tarea", el aviso de
  "Deshacer"), ajústalas; añade una cuando arregles un fallo que se pueda
  reproducir así.
- **GitHub Actions** (`.github/workflows/pruebas.yml`): en cada push a
  `main` ejecuta pytest (Python 3.12, como Vercel), compila la web y pasa
  las pruebas de la interfaz. Vercel publica igualmente aunque fallen:
  avisan, no frenan. Si fallan, el informe con capturas queda en la
  ejecución ("Artifacts").
- Servidores de desarrollo: `.claude/launch.json` (backend :8000, frontend :5173).
  El `backend/.env` local tiene `APP_PASSWORD`, así que la API local pide login:
  para probar la interfaz arranca `backend-prueba` (mismo puerto; se lanza
  desde la raíz para no leer el `.env`, con una BD temporal nueva, sin
  contraseña, IA, iCloud ni Telegram) y ciérralo al acabar. Ojo: en
  PowerShell, poner una variable a `''` la borra, no la deja vacía.
  Si otra sesión ya los tiene en marcha, usa `backend-prueba-2` y
  `frontend-2` (puertos 8010 y 5183; `HUB_API_PORT`/`HUB_WEB_PORT` en
  `vite.config.ts`).
- Para ver la interfaz de verdad: Edge en modo headless controlado por
  CDP (`--remote-debugging-port`) con un script de Python en el scratchpad
  (capturas, clics y `Input.dispatchTouchEvent` para gestos táctiles a
  390 px). Ojo: es el motor de Chrome, no el de Safari; lo del iPhone hay que
  confirmarlo con Marcos.
- Al editar código con barras invertidas (`\n`, expresiones regulares), usa
  la herramienta Edit: los heredocs de la terminal de este equipo convierten
  `\\` en `\` y rompen las cadenas.
- El panel de navegador de la app de escritorio, si está oculto, pausa las
  animaciones: la capa invisible de un menú (`Popover`) que se está cerrando
  se queda encima y se traga el siguiente clic. No es un fallo de la web;
  para probar menús y arrastres usa Edge headless por CDP.
- Vite a veces se queda con una versión vieja de un archivo tras varias
  ediciones seguidas: si el navegador muestra un error que no cuadra con el
  código, toca el archivo (`LastWriteTime`) y recarga.
- Commits: en español, explicando el porqué. Al terminar y probar, haz
  `git push` tú mismo (ver Producción).
