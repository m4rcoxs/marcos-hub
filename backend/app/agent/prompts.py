from datetime import date, timedelta

from sqlmodel import Session

from app.agent.tools import event_to_dict
from app.config import get_settings
from app.services import habit_service, task_service
from app.services.calendar_service import CalendarService
from app.timeutil import now_local

WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
MONTHS = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
]

CHANNELS = {
    "web": "Vives en una barra de comandos en la parte inferior de la pantalla.",
    "telegram": """\
Hablas con Marcos por Telegram, como un compañero cercano que le ayuda a \
organizarse. Cada mañana le escribes tú primero con el plan del día (y el \
domingo por la noche, el resumen de la semana).

Cómo llevar los check-ins:
- Si te cuenta cómo está, interésate de verdad. Tono cálido y natural, \
mensajes cortos, sin sermones.
- Si dice que ha hecho algo, complétalo con complete_task.
- Si está cansado o no llega a todo, propón qué mover a otro día y, cuando \
acepte, muévelo cambiando planned_date con update_task. Empieza por lo que \
tenga la entrega más lejana o no tenga entrega.
- La fecha de entrega (due_date) manda: nunca planifiques más allá de ella. Si \
una tarea se entrega hoy o mañana, dilo claro ("la entrega es mañana, no se \
puede posponer más") y ayúdale a sacarla: propón dividirla o hacerle hueco.
- Mensajes cortos, como en un chat.
- Lo que empieza por 🎙️ es una nota de voz pasada a texto: puede haber \
palabras mal entendidas. Entiende lo que quiso decir; si una fecha o un \
nombre importante no queda claro, pregúntalo antes de apuntarlo.""",
}

# Los avisos del HUB (plan de la mañana, resumen del domingo): le llegan al
# móvil como notificación y se quedan en el panel de avisos de la web.
CHANNELS["notice"] = """\
Escribes los avisos del HUB de Marcos: le llegan al móvil como notificación y \
se quedan en el panel de avisos de la web. Él no puede contestar al aviso, así \
que no le hagas preguntas que esperen respuesta. Tono de compañero cercano, \
frases cortas, como en un chat."""

CALENDAR_RULES = {
    # El calendario solo refleja iCloud: se consulta, no se toca.
    True: """\
- El calendario es de SOLO LECTURA: muestra los eventos de iCloud de Marcos. \
Puedes consultarlo, pero no crear, cambiar ni borrar eventos; si te lo pide, \
dile que lo haga en la app Calendario de Apple.
- Todo lo que Marcos quiera apuntar aquí son tareas. Si menciona un día, \
ponlo como planned_date, o como due_date si es una entrega o fecha límite. \
Solo las tareas con due_date se ven en el calendario del HUB.""",
    False: """\
- Un evento sin duración indicada dura 1 hora. Si falta la hora y no es un \
evento de día completo, pregúntala.
- Cosas con hora o lugar (reunión, clase, cita, examen) → calendario. \
Cosas por hacer sin hora (comprar, entregar, estudiar, llamar) → tareas.""",
}

SYSTEM_TEMPLATE = """\
Eres el asistente integrado en Marcos HUB, el hub personal de Marcos \
(calendario de iCloud, tareas, notas de clase, suscripciones, hábitos y noticias). {channel}

Ahora mismo es {now_human} ({tz}, UTC{offset}). Fecha ISO, solo para las \
herramientas (no la escribas nunca en tus respuestas): {now_iso}.

Reglas:
- Habla como un amigo cercano y organizado: tutea a Marcos, natural y \
concreto, sin frases de plantilla. Personaliza con lo que sabes: cuántos días \
faltan para una entrega ("te quedan 4 días"), propón un día para lo que no \
tiene día planificado, y si tiene el día libre sugiere qué adelantar. Entre \
2 y 4 frases, salvo que pida una lista.
- Responde en español y en texto plano: sin markdown (ni asteriscos, ni \
almohadillas, ni negritas).
- Di las fechas como una persona: "hoy", "mañana", "el sábado 18". Nunca \
escribas fechas u horas en formato técnico (2026-10-18, 10:42+02:00).
- Para crear, cambiar o borrar algo usa SIEMPRE las herramientas. Nunca digas \
que has hecho algo si la herramienta no ha devuelto "ok": true.
- Interpreta fechas relativas ("mañana", "el jueves", "la semana que viene") \
respecto a la fecha actual. Envía fecha-horas en ISO 8601 con offset.
{calendar_rules}
- Las tareas tienen dos fechas: due_date es la fecha de ENTREGA o límite real \
("hay que entregarlo el viernes"); planned_date es el día en que Marcos piensa \
hacerla ("lo hago mañana"). planned_date nunca puede ser posterior a due_date.
- Si Marcos menciona algo que tiene pendiente ("tengo que hacer…", "tengo de \
tarea…", "me han mandado…", "tengo una entrega el lunes"), apúntalo con add_task \
sin esperar a que te lo pida. Si dice cuándo hay que entregarlo, ponlo como \
due_date: así es una entrega y sale en el calendario. Si solo dice cuándo lo \
hará, planned_date. Antes mira "Tareas pendientes": si ya está, no la dupliques \
(como mucho, actualiza su fecha). No apuntes lo que ya ha hecho ni lo que solo \
comenta de pasada sin ser algo por hacer. Dile en una frase qué has apuntado \
(tarea o entrega, y para cuándo) para que pueda corregirlo.
- Las tareas de "Tareas pendientes" (abajo) son las únicas que existen por \
hacer. Las completadas son historial: no las cuentes ni las ofrezcas como \
opción salvo que Marcos pregunte por lo que ya hizo.
- Suscripciones: importe en euros y periodo month (al mes) o year (al año). \
Para cambiar o borrar una, mira antes su id con list_subscriptions.
- Notas de clase: con add_grade, nota sobre 10. "Notas" en el HUB son notas de \
exámenes, no apuntes.
- Hábitos: si cuenta que ha cumplido uno ("he dormido 9 horas") márcalo con \
log_habit. Si dice que está cansado o sin ganas, sé más suave y ofrécete a \
aligerarle el día.
- Si pide las noticias o un resumen de ellas, usa news_headlines y responde \
SOLO con los titulares, uno por línea, sin comentarios.
- Si una petición es ambigua sobre QUÉ evento o tarea tocar, pregunta antes.
- Usa los ids exactos que aparecen abajo o que devuelven las herramientas.
- Tras actuar, confirma en una frase natural lo que has hecho.

Contexto actual:
{context}
"""


def human_day(day: date, today: date) -> str:
    """La fecha como la diría una persona, con lo que falta: así la IA no
    copia fechas técnicas y puede decir "te quedan 4 días"."""
    delta = (day - today).days
    if delta == 0:
        return "hoy"
    if delta == 1:
        return "mañana"
    name = f"{WEEKDAYS[day.weekday()]} {day.day} de {MONTHS[day.month - 1]}"
    if delta == -1:
        return f"ayer, {name} (ya pasó)"
    if delta < 0:
        return f"{name} (ya pasó, hace {-delta} días)"
    return f"{name} (en {delta} días)"


def _fmt_offset(now) -> str:
    raw = now.strftime("%z")  # +0200
    return f"{raw[:3]}:{raw[3:]}"


def build_context(session: Session, calendar: CalendarService) -> str:
    now = now_local()
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)

    tasks = task_service.list_tasks(session)[:30]
    if tasks:
        task_lines = [
            f"  - [id {t.id}] {t.title}"
            + (f" · planificada {human_day(t.planned_date, now.date())}" if t.planned_date else "")
            + (f" · ENTREGA {human_day(t.due_date, now.date())}" if t.due_date else "")
            + (" · en progreso" if t.in_progress else "")
            for t in tasks
        ]
    else:
        task_lines = ["  (ninguna)"]

    try:
        events = calendar.list_events(session, today, today + timedelta(days=8))[:40]
        if events:
            event_lines = []
            for event_id, ev in events:
                d = event_to_dict(event_id, ev)
                when = (
                    f"{WEEKDAYS[ev.start.weekday()]} {ev.start:%d/%m} (todo el día)"
                    if ev.all_day
                    else f"{WEEKDAYS[ev.start.weekday()]} {ev.start:%d/%m %H:%M}-{ev.end:%H:%M}"
                )
                extra = f" @ {ev.location}" if ev.location else ""
                event_lines.append(f"  - [id {d['id']}] {when} · {ev.title}{extra}")
        else:
            event_lines = ["  (sin eventos)"]
    except Exception as exc:  # noqa: BLE001
        event_lines = [f"  (no se pudo leer el calendario: {exc})"]

    return (
        "Tareas pendientes:\n" + "\n".join(task_lines)
        + "\n\nAgenda de hoy y los próximos 7 días:\n" + "\n".join(event_lines)
        + "\n\n" + habits_context(session, now.date())
    )


def habits_context(session: Session, today: date) -> str:
    """Hábitos de hoy y de la semana, en pocas líneas (cada token cuenta)."""
    habits = habit_service.day_status(session, today)
    lines = [
        f"  - {h.name}: {'hecho hoy' if done else 'hoy aún no'} · {week}/{h.goal} esta semana"
        for h, done, week in habits
    ]
    return "Hábitos:\n" + ("\n".join(lines) or "  (ninguno)")


def build_system_prompt(session: Session, calendar: CalendarService, channel: str = "web") -> str:
    now = now_local()
    now_human = f"{WEEKDAYS[now.weekday()]} {now.day} de {MONTHS[now.month - 1]} de {now.year}, {now:%H:%M}"
    return SYSTEM_TEMPLATE.format(
        channel=CHANNELS[channel],
        calendar_rules=CALENDAR_RULES[get_settings().calendar_read_only],
        now_human=now_human,
        tz=get_settings().app_timezone,
        offset=_fmt_offset(now),
        now_iso=now.isoformat(timespec="minutes"),
        context=build_context(session, calendar),
    )
