import { create } from "zustand";

/** Estado puro de interfaz. Los DATOS (tareas, eventos) viven en TanStack
 *  Query, que es quien sabe cuándo están desactualizados. */

export type View = "dashboard" | "school" | "grades" | "projects" | "habits" | "archive" | "settings";
export type Theme = "system" | "light" | "dark";
export type TaskTab = "tasks" | "entregas";
export type CalendarMode ="day" | "week" | "month";

interface UIState {
  view: View;
  setView: (v: View) => void;

  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;

  theme: Theme;
  setTheme: (t: Theme) => void;

  calendarMode: CalendarMode;
  setCalendarMode: (m: CalendarMode) => void;
  cursorDate: Date;
  setCursorDate: (d: Date) => void;

  /** Pestaña de la tarjeta de tareas; compartida entre Inicio y Escolar. */
  taskTab: TaskTab;
  setTaskTab: (t: TaskTab) => void;
}

const readTheme = (): Theme => {
  try {
    return (localStorage.getItem("hub-theme") as Theme) || "system";
  } catch {
    return "system";
  }
};

const readCalendarMode = (): CalendarMode => {
  try {
    const saved = localStorage.getItem("hub-calendar-mode");
    if (saved === "day" || saved === "week" || saved === "month") return saved;
  } catch {
    /* almacenamiento no disponible */
  }
  return "month";
};

/** En pantallas anchas el menú lateral empuja el contenido; en el resto lo cubre. */
export const isWide = () => matchMedia("(min-width: 1024px)").matches;

export const applyTheme = (theme: Theme) => {
  const dark =
    theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
};

export const useUI = create<UIState>((set) => ({
  view: "dashboard",
  setView: (view) => set({ view }),

  sidebarOpen: isWide(),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

  theme: readTheme(),
  setTheme: (theme) => {
    try {
      localStorage.setItem("hub-theme", theme);
    } catch {
      /* almacenamiento no disponible */
    }
    applyTheme(theme);
    set({ theme });
  },

  // Se recuerda la última vista elegida en este dispositivo.
  calendarMode: readCalendarMode(),
  setCalendarMode: (calendarMode) => {
    try {
      localStorage.setItem("hub-calendar-mode", calendarMode);
    } catch {
      /* almacenamiento no disponible */
    }
    set({ calendarMode });
  },
  cursorDate: new Date(),
  setCursorDate: (cursorDate) => set({ cursorDate }),

  // Siempre se abre en "Tareas", que es lo de uso diario.
  taskTab: "tasks",
  setTaskTab: (taskTab) => set({ taskTab }),
}));
