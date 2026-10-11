import { create } from "zustand";

/** Estado puro de interfaz. Los DATOS (tareas, eventos) viven en TanStack
 *  Query, que es quien sabe cuándo están desactualizados. */

export type View = "dashboard" | "school" | "projects" | "habits" | "archive" | "settings";
export type Theme = "system" | "light" | "dark";
export type CalendarMode = "day" | "week";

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
}

const readTheme = (): Theme => {
  try {
    return (localStorage.getItem("hub-theme") as Theme) || "system";
  } catch {
    return "system";
  }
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

  calendarMode: "day",
  setCalendarMode: (calendarMode) => set({ calendarMode }),
  cursorDate: new Date(),
  setCursorDate: (cursorDate) => set({ cursorDate }),
}));
