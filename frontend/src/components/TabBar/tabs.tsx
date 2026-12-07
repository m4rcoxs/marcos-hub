import type { ReactNode } from "react";
import type { View } from "../../stores/uiStore";
import { AREAS, orderAreas } from "../Menu/Menu";
import { GearIcon, MoreIcon, SparkleIcon } from "../icons";

/** Lo que puede ir en la barra de abajo del móvil: el asistente, "Más" o
 *  cualquier sección (menos Inicio, que va siempre en el centro). */
export type TabId = "assistant" | "more" | Exclude<View, "dashboard">;

export interface Tab {
  id: TabId;
  /** Nombre en la barra (corto: caben cinco). */
  label: string;
  /** Nombre en "Más" y en Ajustes. */
  name: string;
  icon: ReactNode;
}

/** Los cuatro huecos, de izquierda a derecha (Inicio va entre el 2.º y el 3.º). */
export const DEFAULT_TABS: TabId[] = ["assistant", "news", "more", "settings"];

const SHORT: Partial<Record<TabId, string>> = { taskboard: "Tareas", subscriptions: "Suscrip." };

/** Todas las opciones, en el orden del menú lateral (con el elegido en Ajustes). */
export function allTabs(menuOrder: string[]): Tab[] {
  const tab = (id: TabId, name: string, icon: ReactNode): Tab => ({ id, name, label: SHORT[id] ?? name, icon });
  const areas = orderAreas(menuOrder).flatMap((area) => [area, ...(area.children ?? [])]);
  return [
    tab("assistant", "IA", <SparkleIcon />),
    ...areas.map((item) => tab(item.view as TabId, item.label, item.icon)),
    tab("settings", "Ajustes", <GearIcon />),
    tab("more", "Más", <MoreIcon />),
  ];
}

const VALID = new Set<string>(["assistant", "more", "settings", ...AREAS.flatMap((a) => [a.view, ...(a.children ?? []).map((c) => c.view)])]);

/** Los cuatro huecos guardados, o los de siempre si lo guardado no vale
 *  (incompleto, repetido o sin "Más", que es por donde se llega al resto). */
export function normalizeTabs(saved: string[] | undefined): TabId[] {
  const ok =
    saved?.length === 4 && new Set(saved).size === 4 && saved.every((id) => VALID.has(id)) && saved.includes("more");
  return ok ? (saved as TabId[]) : DEFAULT_TABS;
}
