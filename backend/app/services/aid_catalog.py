"""La lista inicial de ayudas (diciembre de 2026). La buscó Claude en las
webs oficiales para la situación de Marcos (20 años, segundo de carrera en
la UMA, familia en Ronda y de alquiler en Málaga durante el curso, sin
trabajo). Cada fecha está sacada de la página que se cita en `url` o
`watch_url`; las que ya han pasado son las del último plazo, y la sección
las enseña como "cerrada, vuelve hacia…".

Solo se usa la primera vez (`aid_service.ensure_defaults`): después, lo
que vale es lo guardado, que la revisión semanal va poniendo al día."""

from datetime import date

UMA_BECAS = "https://www.uma.es/becas/info"

DEFAULTS: list[dict] = [
    # ── Becas ────────────────────────────────────────────────────────
    {
        "name": "Beca general del Ministerio",
        "org": "Ministerio de Educación",
        "category": "becas",
        "description": "La beca principal para estudiar. Tiene una parte fija según la renta de tu familia, "
        "otra por vivir fuera de casa durante el curso (residencia) y una variable. Se pide en la "
        "sede electrónica del Ministerio.",
        "amount": "Residencia: unos 2.700 € · más la parte fija y la variable",
        "who": "Depende de los ingresos de tu familia y de las asignaturas que apruebes.",
        "url": f"{UMA_BECAS}/2674/becas-ministerio-de-educacion/",
        "watch_url": f"{UMA_BECAS}/2674/becas-ministerio-de-educacion/",
        "opens": date(2026, 4, 7),
        "closes": date(2026, 5, 19),
        "status": "pedida",  # Marcos la pidió y está esperando la respuesta
    },
    {
        "name": "Beca de alojamiento de la UMA",
        "org": "Universidad de Málaga",
        "category": "becas",
        "description": "Para quien tiene que vivir fuera de casa durante el curso por estudiar en Málaga. "
        "Se pide en ayudaspropias.uma.es (o en el portal del estudiante).",
        "amount": "Hasta 1.200 €",
        "who": "Tener este curso la beca del Ministerio o la de matrícula de la UMA, al menos 48 créditos "
        "matriculados y justificar los gastos de alojamiento en Málaga.",
        "url": f"{UMA_BECAS}/164526/beca-de-alojamiento-uma/",
        "watch_url": f"{UMA_BECAS}/164526/beca-de-alojamiento-uma/",
        "opens": date(2026, 11, 17),
        "closes": date(2026, 12, 18),
    },
    {
        "name": "Beca de manutención de la UMA",
        "org": "Universidad de Málaga",
        "category": "becas",
        "description": "Una ayuda para gastos del día a día durante el curso. Se pide en ayudaspropias.uma.es.",
        "amount": "Hasta 175 €",
        "who": "Tener este curso la beca del Ministerio o la de matrícula de la UMA, al menos 48 créditos "
        "matriculados y la renta familiar por debajo del umbral de la convocatoria.",
        "url": f"{UMA_BECAS}/164525/beca-de-manutencion-uma/",
        "watch_url": f"{UMA_BECAS}/164525/beca-de-manutencion-uma/",
        "opens": date(2026, 11, 17),
        "closes": date(2026, 12, 18),
    },
    {
        "name": "Beca de matrícula de la UMA",
        "org": "Universidad de Málaga",
        "category": "becas",
        "description": "Te paga lo que te quede por pagar de la matrícula. Mientras se resuelve, no se te cobran "
        "los créditos. Se pide en ayudaspropias.uma.es.",
        "amount": "Lo que te toque pagar de matrícula",
        "who": "Cumplir los requisitos académicos y de renta de la convocatoria.",
        "url": f"{UMA_BECAS}/163824/beca-matricula-grado-oficial-UMA/",
        "watch_url": f"{UMA_BECAS}/163824/beca-matricula-grado-oficial-UMA/",
        "opens": date(2026, 10, 19),
        "closes": date(2026, 12, 18),
    },
    {
        "name": "Beca Adriano",
        "org": "Junta de Andalucía",
        "category": "becas",
        "description": "Para quien no consigue la beca del Ministerio solo por las notas (no aprobó bastantes "
        "créditos), pero sí cumple los requisitos de renta.",
        "amount": "Hasta 1.700 € (el curso pasado)",
        "who": "No cumplir los requisitos académicos de la beca del Ministerio. No vale en primero.",
        "url": "https://www.juntadeandalucia.es/educacion/portales/w/"
        "convocatoria-publica-de-la-beca-adriano-para-el-curso-escolar-2025-2026",
        "watch_url": "https://www.juntadeandalucia.es/educacion/portales/w/"
        "convocatoria-publica-de-la-beca-adriano-para-el-curso-escolar-2025-2026",
        "opens": date(2025, 12, 6),
        "closes": date(2026, 1, 5),
    },
    {
        "name": "Beca Santander Ayuda Económica",
        "org": "Universidad de Málaga y Banco Santander",
        "category": "becas",
        "description": "Para los mejores expedientes del curso anterior. Se pide en la web de Santander Open "
        "Academy.",
        "amount": "1.000 €",
        "who": "No estar en primero, haber hecho 60 créditos en la UMA el curso anterior y tener uno de los "
        "mejores expedientes.",
        "url": f"{UMA_BECAS}/162442/becas-santander-ayuda-economica-2026/",
        "watch_url": f"{UMA_BECAS}/162442/becas-santander-ayuda-economica-2026/",
        "opens": date(2026, 7, 27),
        "closes": date(2026, 10, 7),
    },
    {
        "name": "Becas Provincia (Caja Rural del Sur y UMA)",
        "org": "Caja Rural del Sur y Universidad de Málaga",
        "category": "becas",
        "description": "Para estudiantes de la provincia que estudian en la UMA: ayuda para el transporte (de "
        "Ronda a Málaga, por ejemplo) o para el material. Hay 50 becas. Se pide en la web de CRSur.",
        "amount": "500 €",
        "who": "Vivir en la provincia de Málaga y estudiar en la UMA.",
        "url": f"{UMA_BECAS}/152640/becas_provincia/",
        "watch_url": f"{UMA_BECAS}/152640/becas_provincia/",
        "closes": date(2026, 11, 30),
    },
    {
        "name": "Ayuda para sacarte el título de idiomas",
        "org": "Junta de Andalucía (la gestiona la UMA)",
        "category": "becas",
        "description": "Te paga el curso o el examen para acreditar un idioma (el B1 que pide la carrera, un B2 "
        "o un segundo idioma). Se pide en el portal del estudiante.",
        "amount": "Hasta 300 € por título (como mucho 2)",
        "who": "Haber tenido la beca general del Ministerio.",
        "url": "https://www.uma.es/becas/cms/menu/becas-acreditacion-nivel-idiomas/",
        "watch_url": "https://www.uma.es/becas/cms/menu/becas-acreditacion-nivel-idiomas/",
        "opens": date(2026, 7, 10),
        "closes": date(2026, 9, 30),
    },
    {
        "name": "Erasmus y movilidad internacional",
        "org": "Universidad de Málaga",
        "category": "becas",
        "description": "Estudiar un cuatrimestre o un curso en otra universidad del extranjero, con una ayuda al "
        "mes que depende del país. La convocatoria es la del curso siguiente.",
        "amount": "Una ayuda al mes, según el país",
        "who": "Estar matriculado en la UMA y tener el nivel de idioma que pida cada plaza.",
        "url": "https://www.uma.es/relaciones-internacionales/info/163481/27-28-movilidad-internacional-de-grado/",
        "watch_url": "https://www.uma.es/relaciones-internacionales/",
        "opens": date(2026, 10, 2),
        "closes": date(2026, 10, 21),
    },
    {
        "name": "SICUE y ayuda Luisa de Medrano",
        "org": "Universidad de Málaga y Ministerio de Universidades",
        "category": "becas",
        "description": "Estudiar un curso en otra universidad española. Primero hay que conseguir plaza SICUE; "
        "con ella, se piden las ayudas (en diciembre del curso en que te vas).",
        "amount": "Hasta 900 € al mes (Ministerio) y 200 € al mes (UMA)",
        "who": "Tener una plaza SICUE.",
        "url": f"{UMA_BECAS}/164682/ayuda-luisa-medano-uma/",
        "watch_url": "",
        "note": "Solo si tienes plaza SICUE",
    },
    {
        "name": "Beca de colaboración en un departamento",
        "org": "Ministerio de Educación",
        "category": "becas",
        "description": "Colaborar tres horas al día en un departamento de la universidad durante el curso.",
        "amount": "2.000 €",
        "who": "Estar en el último curso de carrera (o en el primero de un máster).",
        "url": f"{UMA_BECAS}/124458/beca-de-colaboracion-con-departamentos/",
        "watch_url": f"{UMA_BECAS}/124458/beca-de-colaboracion-con-departamentos/",
        "opens": date(2026, 7, 21),
        "closes": date(2026, 9, 22),
        "note": "Solo en el último curso",
    },
    {
        "name": "Ayudas de emergencia social de la UMA",
        "org": "Universidad de Málaga",
        "category": "otras",
        "description": "Si de repente pasa algo en casa (un problema económico, por ejemplo) que pone en riesgo "
        "seguir estudiando: ayuda para la matrícula, la comida o el alojamiento.",
        "amount": "Según el caso",
        "who": "Una situación nueva y justificada que te deje en apuros.",
        "url": "https://www.uma.es/media/files/Convocatoria_de_Ayudas_de_Emergencia_Social-1_BOUMA.pdf",
        "watch_url": "",
        "opens": date(2025, 10, 21),
        "closes": date(2026, 9, 30),
        "note": "La de matrícula se pedía hasta el 31 de enero",
    },
    {
        "name": "Bonificación del 99 % de la matrícula",
        "org": "Junta de Andalucía",
        "category": "otras",
        "description": "Lo que apruebas a la primera, el curso siguiente casi no lo pagas. No hay que pedirla: "
        "comprueba al matricularte que sale aplicada.",
        "amount": "99 % de los créditos aprobados",
        "who": "Estudiar en una universidad pública andaluza.",
        "url": "https://www.juntadeandalucia.es/organismos/universidadinvestigacioneinnovacion/areas/universidad/"
        "talento/paginas/guia-99.html",
        "watch_url": "",
        "always_open": True,
        "note": "Se aplica sola al matricularte",
    },
    {
        "name": "Carné Joven de Andalucía",
        "org": "Instituto Andaluz de la Juventud",
        "category": "otras",
        "description": "Descuentos en tiendas, viajes, cultura y transporte. Se pide en la app IAJ.",
        "amount": "Gratis en el móvil (6 € en tarjeta)",
        "who": "Tener de 14 a 30 años y vivir en Andalucía.",
        "url": "https://eyca.org/card/andalucia-spain-card",
        "watch_url": "",
        "always_open": True,
    },
    # ── Transporte ───────────────────────────────────────────────────
    {
        "name": "Abono Único",
        "org": "Ministerio de Transportes",
        "category": "transporte",
        "description": "Viajes sin límite durante 30 días en Cercanías, trenes de Media Distancia (el de Ronda a "
        "Málaga) y autobuses que lleva el Estado. Primero te registras en la web del Ministerio y luego lo "
        "compras en Renfe. El autobús de Ronda a Málaga probablemente no entra: lo lleva la Junta.",
        "amount": "30 € al mes (menores de 26)",
        "who": "Tener menos de 26 años (para el precio joven).",
        "url": "https://www.renfe.com/es/es/viajar/prepara-tu-viaje/trenes-media-distancia-avant/"
        "abonos-media-distancia/media-distancia/abono-unico",
        "watch_url": "",
        "always_open": True,
    },
    {
        "name": "Tarjeta Joven del Consorcio de Málaga",
        "org": "Consorcio de Transporte Metropolitano de Málaga",
        "category": "transporte",
        "description": "Para el metro y los autobuses del área de Málaga, con descuento (el metro, a 0,33 €). "
        "El descuento extra dura hasta el 31 de diciembre de 2026: habrá que ver si lo alargan.",
        "amount": "Viajes con descuento",
        "who": "Menores de 30 años empadronados en la provincia de Málaga.",
        "url": "https://ctmam.es/titulos-de-transporte/tarjeta-joven/",
        "watch_url": "https://ctmam.es/titulos-de-transporte/tarjeta-joven/",
        "always_open": True,
    },
    {
        "name": "Verano Joven",
        "org": "Ministerio de Transportes",
        "category": "transporte",
        "description": "Descuento en autobuses y trenes del Estado para viajar en verano. Hay que registrarse en "
        "la web en cuanto abre (en junio): los códigos se acaban.",
        "amount": "Hasta un 90 % de descuento",
        "who": "Tener de 18 a 30 años.",
        "url": "https://veranojoven.transportes.gob.es/",
        "watch_url": "",
        "opens": date(2026, 7, 1),
        "closes": date(2026, 9, 30),
        "note": "El registro se abre unos días antes, en junio",
    },
    # ── Vivienda ─────────────────────────────────────────────────────
    {
        "name": "Alquiler Joven de Andalucía",
        "org": "Junta de Andalucía",
        "category": "vivienda",
        "description": "Una ayuda nueva para pagar el alquiler, anunciada para 2027. Todavía no tiene fecha. "
        "La anterior (Bono Alquiler Joven) pedía tener ingresos propios: si esta también, no te tocaría.",
        "amount": "250 € al mes durante 2 años",
        "who": "Menores de 35 años con contrato de alquiler (falta saber el resto).",
        "url": "https://www.juntadeandalucia.es/organismos/viviendajuventudyordenaciondelterritorio/areas/"
        "vivienda-rehabilitacion/fomento-alquiler/bono-alquiler-joven/paginas/convocatoria-2025.html",
        "watch_url": "https://www.juntadeandalucia.es/organismos/viviendajuventudyordenaciondelterritorio/areas/"
        "vivienda-rehabilitacion/fomento-alquiler/bono-alquiler-joven/paginas/convocatoria-2025.html",
        "note": "Anunciada, aún sin fecha",
    },
]

# Lo que se le cuenta a la IA para elegir propuestas nuevas. Marcos lo
# cambia desde la sección ("Tu situación").
DEFAULT_PROFILE = (
    "20 años. Estudia segundo de carrera (grado) en la Universidad de Málaga. Su familia vive en Ronda "
    "(provincia de Málaga) y él vive de alquiler en Málaga de septiembre a junio. No trabaja. Ha pedido la "
    "beca del Ministerio. Le interesa estudiar fuera (Erasmus). Va de Ronda a Málaga en autobús a veces."
)

# Páginas que listan las convocatorias de la UMA: un enlace nuevo en ellas
# es una convocatoria nueva (o la del curso siguiente de una que ya está).
UMA_LISTINGS = (
    "https://www.uma.es/becas/cms/menu/becas-uma/",
    "https://www.uma.es/becas/cms/menu/otras-becas/",
    "https://www.uma.es/becas/cms/menu/becas-mefpyd/",
    "https://www.uma.es/becas/cms/menu/becas-movilidad/",
    # Movilidad internacional (Erasmus): solo cuentan los enlaces que hablan de movilidad o convocatorias.
    "https://www.uma.es/relaciones-internacionales/",
)
