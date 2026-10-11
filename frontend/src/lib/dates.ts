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

export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const fmtTime = (d: Date) =>
  d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });

export const fmtLongDate = (d: Date) =>
  cap(d.toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" }));

export const fmtWeekday = (d: Date) =>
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
