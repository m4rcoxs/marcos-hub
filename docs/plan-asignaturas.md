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

**Decidido (Marcos, 14 de diciembre de 2026): del plan de estudios de su
carrera**, el **Grado en Ciberseguridad e Inteligencia Artificial de la
Universidad de Málaga**. El plan vigente es la modificación publicada en el
BOE del 10 de octubre de 2026 (BOE-A-2026-21164); la lista completa, por curso
y cuatrimestre, está al final de este documento ("Anexo"). Como es fija, va
en el código como catálogo (igual que `aid_catalog.py`): un
`degree_catalog.py` con cada asignatura, su curso, cuatrimestre, tipo y
créditos. No hace falta leer ninguna web. En Notas (o en Ajustes), "Elegir
asignaturas de este curso": sale la lista del curso que toque con las
obligatorias ya marcadas, y para las optativas, la lista de optativas. Si el
plan cambia otra vez, se actualiza el catálogo a mano.

Lo que se comprobó antes de que Marcos lo decidiera:

Comprobado el 14 de diciembre de 2026: el Campus Virtual
(`campusvirtual.cv.uma.es`, Moodle) tiene **desactivado el servicio de la
app móvil** (`enablemobilewebservice: 0`) y entra con el inicio de sesión de
la UMA. Así que **no** se puede pedir la lista de cursos con un token de
Moodle, y entrar con su usuario y contraseña desde el servidor no se hace
(sería guardar su contraseña). Opciones, de mejor a peor:

1. **El plan de estudios de su grado** (el elegido: ver arriba).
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

**Como la "vista de grafo" de Obsidian** (lo aclaró Marcos: "un mapa mental
ahí interactivo que lo ves todo"), que es también lo que hace su amigo:

- Cada cosa es un **punto** con su nombre al lado: el curso, cada
  asignatura (más grande y de su color), y sus documentos, exámenes con
  nota, entregas y tareas (más pequeños). Las **líneas** unen cada cosa con
  su asignatura; las asignaturas que comparten algo (un documento, un tema)
  pueden unirse entre sí.
- Se **colocan solos** con una simulación de fuerzas (los puntos se
  repelen y las líneas tiran como muelles, como en Obsidian): queda cada
  asignatura en su racimo.
- Interactivo: **arrastrar** puntos (los demás se recolocan), **acercar y
  alejar** (pellizco o rueda), mover el lienzo, y al pasar o tocar un punto
  se **iluminan sus vecinos** y se apaga el resto. Tocar dos veces abre lo
  suyo (el documento en Drive, la entrega con `EntregaMenu`, la asignatura
  en Notas). Un buscador o filtros (solo documentos, solo entregas) si hace
  falta, como Obsidian.
- Librería: `react-force-graph-2d` (MIT; dibuja en `<canvas>` con
  `d3-force`, aguanta cientos de puntos y ya trae arrastrar, zoom y toques)
  o, más ligero, `d3-force` con un `<canvas>` propio. Va en su propio trozo
  (`manualChunks`) y la sección con `lazy()`.
- Estilo del HUB, no el morado de Obsidian: fondo de la página, puntos con
  el color de cada asignatura y del área (`AreaIcon`), letra Inter, modo
  claro y oscuro, y respeta `prefers-reduced-motion` (sin animación de
  fuerzas: se coloca de golpe). En el móvil (375 px) también tiene que
  funcionar con los dedos; ojo con `touch-action` (la página la tiene en
  `pan-y`: el lienzo necesitará `touch-action: none`).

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

- ¿En qué curso está (1º, 2º…)? Grado: Ciberseguridad e IA de la UMA (ya lo dijo).
- Las 5 asignaturas de Notas, ¿son todas del curso 2026-27?
- Drive: ¿prefiere subir los archivos desde la app de Drive (y que el HUB
  los lea) o subirlos desde el propio HUB (que los guarda en su Drive)?
- El mapa (tipo Obsidian): ¿qué quiere ver unido además de cada cosa con su
  asignatura? (p. ej. documentos del mismo tema entre asignaturas).

## Reglas del proyecto que tocan esto

Ver `CLAUDE.md`: serverless (estado en la BD), `SCHEMA_VERSION`, secretos en
Vercel y en `SECRET_FIELDS`, borrar con `useConfirmDelete` y "Deshacer",
deslizar en las listas, `useToday` para "hoy", cada sección con su dirección
(`PATHS`/`TITLES`) y su color en `SECTIONS`, y nada de proponer multicuentas.

## Anexo: asignaturas del grado (BOE-A-2026-21164, 10 de octubre de 2026)

Grado en Ciberseguridad e Inteligencia Artificial, Universidad de Málaga.
240 ECTS: 60 de formación básica (BA), 138 obligatorias (OB), 30 optativas
(OP) y 12 del Trabajo Fin de Grado (TFG). Todas de 6 ECTS salvo el TFG (12)
y las Prácticas Académicas Externas (18, optativa). Fuente:
https://www.boe.es/boe/dias/2026/10/10/pdfs/BOE-A-2026-21164.pdf

**Primer curso**
- 1.er cuatrimestre: Fundamentos de Ciberseguridad (BA), Programación I (BA),
  Matemáticas I (BA), Fundamentos de Redes Telemáticas (BA), Representación
  del Conocimiento y Razonamiento (BA).
- 2.º cuatrimestre: Identidad Digital y Privacidad (BA), Programación II (BA),
  Matemáticas II (BA), Arquitectura de Computadores (BA), Fundamentos de
  Inteligencia Artificial (OB).

**Segundo curso**
- 1.er cuatrimestre: Seguridad en Servicios y Protocolos de Internet (OB),
  Programación Segura (OB), Probabilidad y Estadística (BA), Sistemas
  Operativos (OB), Aprendizaje Computacional I (OB).
- 2.º cuatrimestre: Seguridad en Aplicaciones Web (OB), Ingeniería del
  Software Seguro (OB), Bases de Datos (OB), Aprendizaje Computacional II
  (OB), Algoritmos de Búsqueda y Optimización Computacional (OB).

**Tercer curso**
- 1.er cuatrimestre: Pentesting y Hacking Ético (OB), Inteligencia Malware
  (OB), Arquitectura de Sistemas Virtualizados (OB), Aprendizaje Profundo
  (OB), Optativa 1.
- 2.º cuatrimestre: Informática Forense y Ciberdelincuencia (OB), Minería de
  Datos (OB), Ciberseguridad en Sistemas de Inteligencia Artificial (OB),
  Robótica Inteligente (OB), Optativa 2.

**Cuarto curso**
- 1.er cuatrimestre: Gestión Inteligente de Anomalías y Ciberincidentes (OB),
  Sistemas de Inteligencia Artificial Ciberseguros (OB), Seguridad en
  Entornos Móviles (OB), Sistemas Biométricos (OB), Optativa 3.
- 2.º cuatrimestre: Optativa 4, Optativa 5, Aspectos Sociales, Éticos y
  Legales de la Ciberseguridad e Inteligencia Artificial (OB), Trabajo Fin de
  Grado (TFG, 12 ECTS).

**Optativas** (30 ECTS en total; con las Prácticas Académicas Externas, 12
más): Aceleradores para Seguridad e Inteligencia Artificial; Análisis Visual
de Datos; Aprendizaje Federado; Arquitecturas Clusters; Arquitecturas
Especializadas; Blockchain; Calidad del Software; Cognición y Comunicación en
Ingeniería del Software; Computación Cuántica; Control Automático de Sistemas
Ciberfísicos; Criptografía y Criptoanálisis; Deep Tech 1; Deep Tech 2;
Desarrollo de Software Crítico; Diseño de Sistemas Operativos; Ingeniería del
Software Dirigida por Modelos; Inteligencia Artificial para Videojuegos;
Modelado y Simulación de Sistemas; Modelización Computacional Predictiva;
Nanotecnología; Prácticas Académicas Externas (18 ECTS); Procesamiento de
Imágenes y Vídeo; Procesamiento del Lenguaje Natural; Programación de Robots;
Programación de Videojuegos; Redes Definidas por Software; Redes
Inalámbricas; Robustez y Explicabilidad en Inteligencia Artificial; Seguridad
en entornos Cloud e IoT; Seguridad en Entornos Industriales y Robotizados;
Servicios Multimedia; Sistemas de Producción Inteligente; Sistemas
Electrónicos para IoT; Sistemas de Información para la Industria; Software
para Entornos Móviles; Teoría de la Información y la Codificación; Visión por
Computador; Vulnerabilidades Hardware.
