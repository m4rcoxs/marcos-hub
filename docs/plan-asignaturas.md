# Plan: asignaturas por curso, documentos en Google Drive y mapa

**Estado: apuntado, sin empezar.** Marcos lo pidió el 14 de diciembre de 2026
y dijo que no se haga todavía: se empieza cuando él lo diga. Este documento
es para quien lo construya (Claude en otra conversación): léelo entero antes
de tocar nada y resuelve primero las "Preguntas antes de empezar".

## Qué quiere Marcos (con sus palabras)

- Le gusta de la app **UpGrade: Estudia con IA** (App Store, de Sergi Mejuto)
  que le das tus documentos y te hace un **mapa mental**. Su amigo lo tiene
  también en su proyecto (github.com/Gekamil/StudentHub): "un mapa mental de
  tus asignaturas con tus documentos, tus notas, todo lo que le vas poniendo".
- Algo **más centralizado**: sacar las asignaturas que tiene (del Campus
  Virtual o de la web de la universidad), o una lista para **elegir las que
  tiene ese año**.
- **Notas por curso**: ahora tiene 5 asignaturas (las de este curso); al ir
  añadiendo cursos "se va a hacer enorme". Quiere **elegir el año** en el que
  está y ver sus notas de ese año.
- Una sección que sea **el mapa** de todo lo que tiene, con sus documentos.
- Los documentos **no se suben a la base de datos**: se quedan en su **Google
  Drive** ("yo lo subo a Google Drive y de ahí se coge"), como hace su amigo.

## Cómo lo hacen los otros (visto el 14 de diciembre de 2026)

- **UpGrade**: convierte PDFs y fotos en apuntes, hace "MasterClasses" y
  exámenes de práctica con IA, un profe de IA por asignatura, plan de estudio
  por sesiones y progreso por asignatura. De pago (12,99 €/mes).
- **StudentHub (el amigo)**: el mapa de nodos une asignaturas, apuntes,
  tareas y entregas (README, captura `docs/media/mapa.webp`). Los archivos van
  al Drive de cada persona, en una carpeta "StudentHub", con el permiso
  `drive.file` (la app solo ve lo que crea ella); el permiso de Google se
  guarda cifrado (`api/drive.js`, `src/hub/drive.js`). Los PDF se leen en el
  navegador con pdf.js y se trocean por apartados para preguntarles
  (`src/hub/docs.js`). Su caso es multiusuario con Firebase: el nuestro es de
  un solo usuario y puede ser mucho más sencillo.

## Lo que hay hoy en el HUB

- `subject` (nombre, `mode`, posición) y `exam` (nota, peso) en
  `backend/app/models.py`; la sección Notas es `components/School/Subjects.tsx`.
  No hay curso académico: todas las asignaturas salen juntas.
- El Campus Virtual ya se lee por su calendario exportado
  (`campus_service.py`, `CAMPUS_ICAL_URL`): de ahí salen las entregas, con el
  nombre del curso en las notas ("Campus Virtual · curso").
- Los exámenes con fecha están en el Calendario de Apple, no en Notas.

## Diseño propuesto

### 1. Notas por curso académico (lo primero: no depende de nada)

- Añadir a `subject` el curso académico (`course_year`, p. ej. "2026-27") y,
  si sirve, el curso del grado (1º, 2º…) y el cuatrimestre. Sube
  `SCHEMA_VERSION` y añade las columnas en `_add_missing_columns`.
- Las asignaturas que ya existen pasan al curso actual (el curso empieza en
  septiembre: de septiembre a agosto).
- En Notas, arriba, un selector del curso (`Segmented` si son pocos, o un
  menú anclado si son muchos) que empieza en el actual. Las de otros años
  siguen guardadas y con su media.
- El asistente (`add_grade`) y el plan de la mañana (`grade_lines`) solo
  miran las del curso actual.

### 2. De dónde sacar la lista de asignaturas

Comprobado el 14 de diciembre de 2026: el Campus Virtual
(`campusvirtual.cv.uma.es`, Moodle) tiene **desactivado el servicio de la
app móvil** (`enablemobilewebservice: 0`) y entra con el inicio de sesión de
la UMA. Así que **no** se puede pedir la lista de cursos con un token de
Moodle, y entrar con su usuario y contraseña desde el servidor no se hace
(sería guardar su contraseña). Opciones, de mejor a peor:

1. **El plan de estudios de su grado** en la web pública de la UMA: lista
   todas las asignaturas por curso y cuatrimestre, sin iniciar sesión. Se lee
   una vez (o cuando Marcos pulse "Actualizar") y Marcos **marca las que
   tiene este año**. Hay que localizar la página exacta de su grado.
2. **El calendario del Campus** que ya leemos: los cursos que aparecen en
   sus eventos sirven para proponer las de este curso (solo salen las que
   tienen entregas con fecha).
3. **A mano**, como ahora (siempre disponible).

### 3. Documentos en Google Drive

- Una carpeta en su Drive, por ejemplo `HUB/<curso>/<asignatura>/`, donde
  Marcos sube sus PDFs y apuntes desde la app de Drive. El HUB guarda solo
  los datos del archivo (nombre, id de Drive, tipo, enlace, asignatura),
  nunca el archivo: tabla nueva `document`.
- Conexión: **Ajustes → Conexiones → Google Drive**, como el Campus. Una sola
  vez: Marcos da permiso en Google y el servidor guarda el permiso
  (refresh token) en `kv`. Al ser un solo usuario no hace falta el cifrado
  por cuenta del amigo, pero el token nunca sale en respuestas ni en el
  registro de errores (añadirlo a `scrub`/`SECRET_FIELDS`).
- El cron (cada pocas horas) y el botón "Actualizar" leen la carpeta y
  enlazan cada archivo con su asignatura por el nombre de la carpeta. Serverless:
  nada en memoria, todo en la BD.
- **Ojo con el permiso de Google (decidir al empezar):**
  - `drive.file` (el del amigo) es el más seguro y Google no pide revisar la
    app, pero solo ve los archivos que crea o abre la propia app. Para leer
    lo que Marcos sube desde la app de Drive habría que elegir la carpeta
    con el selector de Google (Google Picker); **comprobar** que así da acceso
    a lo que se añada después a esa carpeta.
  - `drive.readonly` ve todo su Drive. Es un permiso "restringido": con la
    app de Google en modo "Testing" el permiso caduca a los 7 días (habría
    que volver a conectar cada semana). Evitarlo si el anterior sirve.
- Marcos tendrá que crear un proyecto en Google Cloud con su cuenta
  (gratis) y un cliente OAuth "Aplicación web" con la dirección de vuelta
  `https://marcos-hub-rho.vercel.app/api/drive/callback`. Los datos van en
  **Vercel** (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), nunca en el chat.
  Dale los pasos uno a uno con dónde pulsar. La CSP de `vercel.json` tendrá
  que permitir lo que haga falta de Google (si se usa el Picker).

### 4. La sección Mapa (Escolar → Mapa, `/mapa`)

- Un mapa de nodos del curso elegido: en el centro el curso; alrededor sus
  asignaturas (con su color); de cada una cuelgan sus documentos, exámenes
  con nota, entregas y tareas. Tocar un nodo abre lo suyo (el documento en
  Drive, la entrega con `EntregaMenu`, la asignatura en Notas).
- Para el dibujo, `@xyflow/react` (React Flow, MIT) es lo habitual: mover,
  acercar y alejar con los dedos. Va en su propio trozo (`manualChunks`) y la
  sección con `lazy()`. Alternativa sin dependencia: un mapa radial propio en
  SVG si basta con verlo y tocar.
- Estilo Apple y del HUB: nodos con el color del área (`AreaIcon`), fondo
  neutro, funciona a 375 px (en el móvil, quizá una lista desplegable en vez
  del dibujo).

### 5. Mapa mental de un documento (lo de UpGrade; lo último)

- Con IA: Gemini puede leer un PDF y devolver su esquema (temas y
  apartados); se guarda una vez por documento y no se vuelve a pedir. Gasta
  cupo: Gemini gratis da unas 20 consultas al día (`ai_quota.py`), así que
  solo cuando Marcos lo pida, nunca para todos de golpe, y sin tocar la
  reserva de las noticias.
- Sin IA (gratis): sacar los títulos del PDF por su tamaño de letra, como el
  amigo (`pagesOf` en su `src/hub/docs.js`).

## Orden de trabajo

1. Notas por curso (apartado 1), con sus tests. Se puede usar ya.
2. Lista de asignaturas del plan de estudios y elegir las del año (apartado 2).
3. Conexión con Google Drive y lista de documentos por asignatura (apartado 3).
4. Sección Mapa (apartado 4).
5. Esquema de cada documento (apartado 5), solo si Marcos lo sigue queriendo.

Cada fase se prueba entera (tests, build, pruebas de la interfaz en
ordenador y móvil), se sube y se le enseña a Marcos antes de la siguiente.

## Preguntas antes de empezar

- ¿Qué grado estudia y en qué curso está? (para encontrar su plan de estudios).
- Las 5 asignaturas de Notas, ¿son todas del curso 2026-27?
- Drive: ¿prefiere subir los archivos desde la app de Drive (y que el HUB
  los lea) o subirlos desde el propio HUB (que los guarda en su Drive)?
- El mapa: ¿basta con ver y abrir, o quiere también mover los nodos?

## Reglas del proyecto que tocan esto

Ver `CLAUDE.md`: serverless (estado en la BD), `SCHEMA_VERSION`, secretos en
Vercel y en `SECRET_FIELDS`, borrar con `useConfirmDelete` y "Deshacer",
deslizar en las listas, `useToday` para "hoy", cada sección con su dirección
(`PATHS`/`TITLES`) y su color en `SECTIONS`, y nada de proponer multicuentas.
