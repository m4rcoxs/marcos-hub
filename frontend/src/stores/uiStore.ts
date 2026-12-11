import { create } from "zustand";
import { PATHS, projectFromPath, projectPath, titleOf, viewFromPath } from "../lib/routes";

/** Estado puro de interfaz. Los DATOS (tareas, eventos) viven en TanStack
 *  Query, que es quien sabe cuándo están desactualizados. */

export type View = "dashboard" | "school" | "grades" | "tasks" | "taskboard" | "subscriptions" | "news" | "projects" | "habits" | "aids" | "settings";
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

  /** Proyecto abierto (/proyectos/<id>); null = la lista de proyectos. */
  projectId: number | null;
  /** `replace`: sin dejar la ficha en el historial (p. ej. tras borrarlo). */
  openProject: (id: number | null, options?: { replace?: boolean }) => void;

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
  // La barra de la hora (app instalada) y la de Safari toman este color:
  // que sigan el tema elegido aunque no coincida con el del sistema.
  for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
    meta.setAttribute("content", dark ? "#000000" : "#f2f2f7");
};

/** La sección (y el proyecto) de la dirección actual. Una dirección que no
 *  existe pasa a "/". */
const fromLocation = () => {
  const view = viewFromPath(location.pathname);
  const projectId = projectFromPath(location.pathname);
  return { view, projectId };
};
const initial = (() => {
  const state = fromLocation();
  const path = state.projectId !== null ? projectPath(state.projectId) : PATHS[state.view];
  if (path !== location.pathname) history.replaceState(null, "", path + location.search);
  document.title = titleOf(state.view);
  return state;
})();

export const useUI = create<UIState>((set, get) => ({
  view: initial.view,
  // Cada sección tiene su dirección: cambiar de sección la añade al historial.
  setView: (view) => {
    if (view === get().view && get().projectId === null) return;
    history.pushState(null, "", PATHS[view]);
    document.title = titleOf(view);
    set({ view, projectId: null });
  },

  projectId: initial.projectId,
  openProject: (projectId, { replace = false } = {}) => {
    const path = projectId === null ? PATHS.projects : projectPath(projectId);
    if (replace) history.replaceState(null, "", path);
    else history.pushState(null, "", path);
    document.title = titleOf("projects"); // la ficha pone el nombre del proyecto
    set({ view: "projects", projectId });
    window.scrollTo(0, 0);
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
  const state = fromLocation();
  document.title = titleOf(state.view);
  useUI.setState(state);
});
