import type { View } from "../stores/uiStore";

/** La dirección de cada sección (marcos-hub…/habitos): al recargar se
 *  vuelve a la misma, y atrás/adelante del navegador van de una a otra.
 *  Sin tildes, para que la barra de direcciones las muestre tal cual. */
export const PATHS: Record<View, string> = {
  dashboard: "/",
  school: "/escolar",
  grades: "/notas",
  tasks: "/tareas",
  taskboard: "/tablero",
  subscriptions: "/suscripciones",
  news: "/noticias",
  projects: "/proyectos",
  habits: "/habitos",
  aids: "/ayudas",
  settings: "/ajustes",
};

const TITLES: Record<View, string> = {
  dashboard: "Marcos HUB",
  school: "Escolar",
  grades: "Notas",
  tasks: "Centro de tareas",
  taskboard: "Tablero",
  subscriptions: "Suscripciones",
  news: "Noticias",
  projects: "Proyectos",
  habits: "Hábitos",
  aids: "Ayudas",
  settings: "Ajustes",
};

const BY_PATH = new Map(Object.entries(PATHS).map(([view, path]) => [path, view as View]));

const PROJECT = /^\/proyectos\/(\d+)\/?$/i;

/** La sección de una dirección; si no existe (o está mal escrita), Inicio. */
export const viewFromPath = (pathname: string): View =>
  PROJECT.test(pathname) ? "projects" : (BY_PATH.get(pathname.replace(/\/+$/, "").toLowerCase() || "/") ?? "dashboard");

/** El proyecto abierto en /proyectos/<id>, o null. */
export const projectFromPath = (pathname: string): number | null => {
  const match = PROJECT.exec(pathname);
  return match ? Number(match[1]) : null;
};

export const projectPath = (id: number) => `${PATHS.projects}/${id}`;

/** Título de la pestaña y del historial del navegador. */
export const titleOf = (view: View) => (view === "dashboard" ? TITLES.dashboard : `${TITLES[view]} · Marcos HUB`);
