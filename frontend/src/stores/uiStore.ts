import { create } from "zustand";
import { PATHS, titleOf, viewFromPath } from "../lib/routes";

/** Estado puro de interfaz. Los DATOS (tareas, eventos) viven en TanStack
 *  Query, que es quien sabe cuándo están desactualizados. */

export type View = "dashboard" | "school" | "grades" | "taskboard" | "subscriptions" | "news" | "projects" | "habits" | "archive" | "settings";
export type Theme = "system" | "light" | "dark";
/** Dónde está en pantalla lo que se ha pulsado: el menú sale de ahí. */
export interface Anchor {
  left: number;
  top: number;
  width: number;
  height: number;
}
export const anchorOf = (el: Element): Anchor => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { left, top, width, height };
};

/** Menú de entregas: una existente (por id), una nueva para un día, o cerrado. */
export type EntregaEditor = (({ id: number } | { date: string }) & { anchor: Anchor }) | null;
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

  /** Las entregas se crean y gestionan desde el calendario, en una hoja aparte. */
  entrega: EntregaEditor;
  openEntrega: (e: NonNullable<EntregaEditor>) => void;
  closeEntrega: () => void;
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

/** La sección de la dirección actual. Una dirección que no existe pasa a "/". */
const initialView = (): View => {
  const view = viewFromPath(location.pathname);
  if (PATHS[view] !== location.pathname) history.replaceState(null, "", PATHS[view] + location.search);
  document.title = titleOf(view);
  return view;
};

export const useUI = create<UIState>((set, get) => ({
  view: initialView(),
  // Cada sección tiene su dirección: cambiar de sección la añade al historial.
  setView: (view) => {
    if (view === get().view) return;
    history.pushState(null, "", PATHS[view]);
    document.title = titleOf(view);
    set({ view });
  },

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

  entrega: null,
  openEntrega: (entrega) => set({ entrega }),
  closeEntrega: () => set({ entrega: null }),
}));

// Atrás y adelante del navegador (o el gesto de volver en el móvil).
window.addEventListener("popstate", () => {
  const view = viewFromPath(location.pathname);
  document.title = titleOf(view);
  useUI.setState({ view });
});
