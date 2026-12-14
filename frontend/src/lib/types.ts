export type TaskColor = "orange" | "green" | "purple" | "pink" | "yellow";

export interface Task {
  id: number;
  title: string;
  notes: string | null;
  /** Fecha de entrega (límite real). */
  due_date: string | null;
  /** Hora límite de la entrega ("23:59"); de momento solo en las del Campus Virtual. */
  due_time?: string | null;
  /** Día en que piensas hacerla; nunca posterior a la entrega. */
  planned_date: string | null;
  /** Color de su entrega en el calendario. */
  color: TaskColor;
  /** Columna "En progreso" del Centro de tareas. */
  in_progress: boolean;
  /** Subtarea de esa tarea (Centro de tareas); null = tarea principal. */
  parent_id?: number | null;
  position: number;
  completed_at: string | null;
  archived: boolean;
}

export interface CalEvent {
  id: string;
  calendar: string;
  title: string;
  start: string;
  end: string;
  all_day: boolean;
  location: string | null;
  notes: string | null;
  recurring: boolean;
  source: string;
}

export interface AppStatus {
  calendar_source: "icloud" | "local";
  calendar_last_sync: string | null;
  calendar_error: string | null;
  /** Entregas del Campus Virtual: si hay enlace configurado, última lectura y su error. */
  campus: boolean;
  campus_last_sync: string | null;
  campus_error: string | null;
  llm_provider: string | null;
  llm_model: string | null;
  /** IA de reserva, por orden, si la principal falla o se queda sin cuota. */
  llm_backup: string[];
  telegram: "off" | "needs_chat_id" | "on";
  telegram_mode: "polling" | "webhook" | null;
  telegram_error: string | null;
  login: boolean;
  checkin_morning: string | null;
  checkin_evening: string | null;
  timezone: string;
}

export interface AuthState {
  /** false = el servidor no pide contraseña (desarrollo local). */
  required?: boolean;
  authenticated: boolean;
}

/** Un fallo guardado (Ajustes → Errores). Los repetidos van juntos. */
export interface ErrorEntry {
  id: number;
  /** "servidor" | "web" */
  origin: string;
  /** Dónde: "Noticias", "IA", "Hábitos", "Web · iPhone · Safari"… */
  area: string;
  /** "error" | "aviso" (algo de fuera que no ha respondido, p. ej.) */
  level: string;
  message: string;
  detail: string;
  count: number;
  first_seen: string;
  last_seen: string;
}

/** Una sesión abierta (Ajustes → Sesiones). Fechas en ISO (UTC). */
export interface AuthSessionInfo {
  /** "iPhone · Safari", "Windows · Edge"… */
  device: string;
  /** Ciudad y país desde donde se entró (puede ir vacío). */
  place: string;
  created_at: string;
  last_seen: string;
  /** La de este dispositivo. */
  current: boolean;
}

export type ChatStreamEvent =
  | { type: "tool"; name: string; label: string; ok: boolean }
  | { type: "message"; content: string }
  | { type: "error"; message: string };

// ── Escolar ──
export type GradeMode = "average" | "weighted";

export interface Exam {
  id: number;
  name: string;
  /** Sobre 10; null = aún sin nota. */
  grade: number | null;
  /** % de la nota final (solo cuenta en modo "weighted"). */
  weight: number | null;
}

export interface Subject {
  id: number;
  name: string;
  mode: GradeMode;
  exams: Exam[];
  /** La calcula el servidor con los exámenes que ya tienen nota. */
  final_grade: number | null;
  /** Si solo queda un examen sin nota: lo que hay que sacar en él para el 5
   *  (0 = aprobado pase lo que pase; más de 10 = no llega ni con un 10). */
  needed_to_pass: { exam_id: number; grade: number } | null;
  weight_total: number;
}

export type BillingPeriod = "month" | "year";

export interface Subscription {
  id: number;
  name: string;
  /** En euros, por cada `period`. */
  amount: number;
  period: BillingPeriod;
}

/** Lo devuelven todas las rutas de suscripciones, con los totales ya hechos. */
export interface SubscriptionSummary {
  subscriptions: Subscription[];
  monthly_total: number;
  yearly_total: number;
}

export type NewsCategory = "España" | "Economía" | "Tecnología" | "Deportes" | "Ciberseguridad" | "IA";

export interface NewsItem {
  /** Titular, enlace y medio son los del periódico; el resumen lo escribe la IA. */
  title: string;
  link: string;
  source: string;
  category: NewsCategory;
  summary: string;
  published: string;
  /** La foto que manda el medio (los resúmenes antiguos no la tienen). */
  image?: string | null;
}

/** El resumen del día: se prepara cada mañana a la hora del check-in. */
export interface NewsDigest {
  date: string | null;
  generated_at: string | null;
  items: NewsItem[];
  /** Ciberseguridad e IA, aparte: una de cada medio. */
  field: NewsItem[];
  /** Cuántas veces se puede actualizar a mano sin dejar sin IA el resumen de
   *  la mañana (null = sin límite que contar) y cuándo vuelve a haber. */
  refreshes_left: number | null;
  refreshes_reset_at: string;
}

/** Color de la app (el azul de siempre u otro color de sistema de Apple). */
export type Accent = "blue" | "purple" | "pink" | "orange" | "green" | "graphite";

/** Preferencias que se comparten entre dispositivos. */
export interface Preferences {
  accent: Accent;
  /** Vistas del menú lateral en el orden elegido; vacío = el de siempre. */
  menu_order: string[];
  /** Los cuatro huecos de la barra de abajo del móvil; vacío = los de siempre. */
  tab_bar: string[];
}

/** En qué check-in de Telegram se pregunta: el sueño, al despertar; el resto, por la noche. */
/** Cuándo lo pregunta Telegram; "health" = lo marca solo el atajo del iPhone (pasos). */
export type HabitAsk = "morning" | "evening" | "health";

export interface Habit {
  id: number;
  name: string;
  color: TaskColor;
  /** Días a la semana para cerrar el anillo (1-7). */
  goal: number;
  ask: HabitAsk;
  /** Días cumplidos de la semana pedida (YYYY-MM-DD). */
  days: string[];
  /** Días seguidos cumplidos hasta hoy (o hasta ayer, si hoy aún no). */
  streak: number;
}

/** Lo devuelven todas las rutas de hábitos: la semana que se está viendo. */
export interface HabitWeek {
  today: string;
  /** Lunes de la semana. */
  week_start: string;
  habits: Habit[];
  /** Pasos de cada día de la semana (YYYY-MM-DD), los que han llegado del iPhone. */
  steps: Record<string, number>;
  /** Pasos para dar el día por cumplido (10.000). */
  steps_goal: number;
}

export type NewHabit = Pick<Habit, "name"> & Partial<Pick<Habit, "color" | "goal" | "ask" | "days">>;

export type ProjectStatus = "active" | "paused" | "done";
export type ProjectItemKind = "link" | "email" | "phone" | "text";

/** Una línea de la ficha de un proyecto: un enlace, un correo, un teléfono o un dato. */
export interface ProjectItem {
  id: string;
  kind: ProjectItemKind;
  label: string;
  value: string;
}

export interface Project {
  id: number;
  name: string;
  description: string;
  status: ProjectStatus;
  /** 0-100 */
  progress: number;
  /** Uno de los cinco de siempre o, solo aquí, uno elegido a mano (#rrggbb). */
  color: TaskColor | `#${string}`;
  /** Enlace principal (vacío si no tiene). */
  url: string;
  items: ProjectItem[];
}

export type AidCategory = "becas" | "transporte" | "vivienda" | "otras";
/** "" = sin marcar; "descartada" = no me toca (va a Ocultas). */
export type AidStatus = "" | "interesa" | "pedida" | "concedida" | "descartada";

/** Una ayuda (beca, abono, ayuda al alquiler…) con su último plazo conocido. */
export interface Aid {
  id: number;
  name: string;
  org: string;
  category: AidCategory;
  description: string;
  amount: string;
  who: string;
  url: string;
  watch_url: string;
  /** YYYY-MM-DD; pueden ser las del año pasado (entonces sale como cerrada). */
  opens: string | null;
  closes: string | null;
  always_open: boolean;
  note: string;
  status: AidStatus;
  /** Propuesta nueva (del BOE, del BOJA o de la UMA) sin aceptar aún. */
  review: boolean;
  source: "catalog" | "manual" | "boe" | "boja" | "uma";
  task_id: number | null;
  position: number;
  checked_at: string | null;
  changed_at: string | null;
  change_note: string;
}

export interface AidSummary {
  items: Aid[];
  /** Lo que la IA sabe de Marcos para elegir propuestas. */
  profile: string;
  /** La última revisión de una página oficial. */
  last_check: string | null;
}

/** Un aviso del HUB: sale en el panel de la campana y llega al móvil como notificación. */
export interface Notice {
  id: number;
  kind: "morning" | "weekly" | "evening";
  title: string;
  body: string;
  /** Día al que se refiere (YYYY-MM-DD). */
  day: string;
  read: boolean;
  /** Cuándo se creó (ISO, en UTC). */
  created_at: string;
}

export interface Notices {
  items: Notice[];
  unread: number;
}
