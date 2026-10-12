export type TaskColor = "orange" | "green" | "purple" | "pink" | "yellow";

export interface Task {
  id: number;
  title: string;
  notes: string | null;
  /** Fecha de entrega (límite real). */
  due_date: string | null;
  /** Día en que piensas hacerla; nunca posterior a la entrega. */
  planned_date: string | null;
  /** Color de su entrega en el calendario. */
  color: TaskColor;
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
  llm_provider: string | null;
  llm_model: string | null;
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

export type ChatStreamEvent =
  | { type: "tool"; name: string; label: string; ok: boolean }
  | { type: "message"; content: string }
  | { type: "error"; message: string };
