import type { View } from "../stores/uiStore";

/** La dirección de cada sección (marcos-hub…/habitos): al recargar se
 *  vuelve a la misma, y atrás/adelante del navegador van de una a otra.
 *  Sin tildes, para que la barra de direcciones las muestre tal cual. */
export const PATHS: Record<View, string> = {
  dashboard: "/",
  school: "/escolar",
  grades: "/notas",
  taskboard: "/tareas",
  subscriptions: "/suscripciones",
  news: "/noticias",
  projects: "/proyectos",
  habits: "/habitos",
  archive: "/completadas",
  settings: "/ajustes",
};

const TITLES: Record<View, string> = {
  dashboard: "Marcos HUB",
  school: "Escolar",
  grades: "Notas",
  taskboard: "Centro de tareas",
  subscriptions: "Suscripciones",
  news: "Noticias",
  projects: "Proyectos",
  habits: "Hábitos",
  archive: "Tareas completadas",
  settings: "Ajustes",
};

const BY_PATH = new Map(Object.entries(PATHS).map(([view, path]) => [path, view as View]));

/** La sección de una dirección; si no existe (o está mal escrita), Inicio. */
export const viewFromPath = (pathname: string): View =>
  BY_PATH.get(pathname.replace(/\/+$/, "").toLowerCase() || "/") ?? "dashboard";

/** Título de la pestaña y del historial del navegador. */
export const titleOf = (view: View) => (view === "dashboard" ? TITLES.dashboard : `${TITLES[view]} · Marcos HUB`);
