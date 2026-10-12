const LOCALE = "es-ES";

export const startOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

export const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

/** Lunes de la semana de `d`. */
export const startOfWeek = (d: Date) => {
  const x = startOfDay(d);
  return addDays(x, -((x.getDay() + 6) % 7));
};

export const startOfMonth = (d: Date) => {
  const x = startOfDay(d);
  x.setDate(1);
  return x;
};

/** Mismo día en otro mes; si no existe (31 → febrero), el último de ese mes. */
export const addMonths = (d: Date, n: number) => {
  const x = new Date(d.getFullYear(), d.getMonth() + n, 1, d.getHours(), d.getMinutes());
  const lastDay = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
  x.setDate(Math.min(d.getDate(), lastDay));
  return x;
};

export const sameDay =(a: Date, b: Date) => a.toDateString() === b.toDateString();

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const fmtTime = (d: Date) =>
  d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });

export const fmtLongDate = (d: Date) =>
  cap(d.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" }));

export const fmtMonth = (d: Date) =>
  cap(d.toLocaleDateString(LOCALE, { month: "long", year: "numeric" }));

export const fmtWeekday =(d: Date) =>
  cap(d.toLocaleDateString(LOCALE, { weekday: "short" }).replace(".", ""));

export const fmtShortDate = (d: Date) =>
  d.toLocaleDateString(LOCALE, { day: "numeric", month: "short" }).replace(".", "");

export const fmtRange = (start: Date, end: Date) => {
  const sameMonth = start.getMonth() === end.getMonth();
  const a = start.toLocaleDateString(LOCALE, { day: "numeric", ...(sameMonth ? {} : { month: "short" }) });
  const b = end.toLocaleDateString(LOCALE, { day: "numeric", month: "long" });
  return `${a.replace(".", "")} – ${b}`;
};

export const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** Fecha local como YYYY-MM-DD (el formato de las fechas de las tareas). */
export const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "Hoy", "Mañana" o "12 oct" para una fecha YYYY-MM-DD. */
export const fmtDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  const today = new Date();
  if (sameDay(d, today)) return "Hoy";
  if (sameDay(d, addDays(today, 1))) return "Mañana";
  return fmtShortDate(d);
};
