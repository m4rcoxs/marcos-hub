import { AnimatePresence } from "motion/react";
import { useState } from "react";
import { usePreferences, useSetPreferences } from "../../hooks/usePreferences";
import { cn } from "../../lib/cn";
import { anchorOf, type Anchor } from "../../stores/uiStore";
import { CheckIcon, ChevronRight, HomeIcon } from "../icons";
import { Popover } from "../Popover";
import { allTabs, DEFAULT_TABS, normalizeTabs, type TabId } from "../TabBar/tabs";

const POSITIONS = ["Izquierda", "Segunda", "Cuarta", "Derecha"];

/** Ajustes → qué va en cada hueco de la barra de abajo del móvil. Inicio va
 *  siempre en el centro. Elegir algo que ya está en otro hueco los cambia de
 *  sitio; "Más" no se puede quitar (es por donde se llega al resto). Se
 *  guarda en el servidor, como el orden del menú. */
export function TabBarSettings() {
  const prefs = usePreferences().data;
  const setPrefs = useSetPreferences();
  const tabs = allTabs(prefs?.menu_order ?? []);
  const byId = new Map(tabs.map((t) => [t.id, t]));
  const slots = normalizeTabs(prefs?.tab_bar);
  const custom = slots.some((id, i) => id !== DEFAULT_TABS[i]);
  const [editing, setEditing] = useState<{ index: number; anchor: Anchor } | null>(null);

  const assign = (index: number, id: TabId) => {
    const next = [...slots];
    const from = next.indexOf(id);
    if (from !== -1) next[from] = next[index]; // ya estaba en otro hueco: se cambian
    next[index] = id;
    setPrefs.mutate({ tab_bar: next });
  };

  const row = (index: number) => {
    const tab = byId.get(slots[index])!;
    return (
      <button
        key={index}
        onClick={(e) => setEditing({ index, anchor: anchorOf(e.currentTarget) })}
        className="flex w-full items-center justify-between gap-4 py-3 text-left active:opacity-60"
      >
        <span className="text-[17px] text-ink">{POSITIONS[index]}</span>
        <span className="flex min-w-0 items-center gap-2 text-[17px] text-muted">
          <span className="text-accent">{tab.icon}</span>
          <span className="truncate">{tab.name}</span>
          <ChevronRight width={16} height={16} className="shrink-0 text-faint" />
        </span>
      </button>
    );
  };

  // En el hueco de "Más" solo se puede cambiar de sitio con otro hueco.
  const options =
    editing && slots[editing.index] === "more" ? tabs.filter((t) => slots.includes(t.id)) : tabs;

  return (
    <>
      {/* Vista previa, tal como se ve en el móvil */}
      <div className="mb-3 flex h-14 items-stretch gap-0.5 rounded-full border border-line bg-surface p-1 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
        {[...slots.slice(0, 2), "dashboard" as const, ...slots.slice(2)].map((id) => {
          const tab = id === "dashboard" ? { label: "Inicio", icon: <HomeIcon /> } : byId.get(id)!;
          return (
            <div
              key={id}
              className={cn(
                "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full",
                id === "dashboard" ? "bg-fill text-accent" : "text-ink",
              )}
            >
              <span className="[&>svg]:size-5">{tab.icon}</span>
              <span className="max-w-full truncate px-1 text-[10px] font-medium leading-tight">{tab.label}</span>
            </div>
          );
        })}
      </div>

      <div className="card divide-y divide-line !py-1">
        {row(0)}
        {row(1)}
        <div className="flex items-center justify-between gap-4 py-3">
          <span className="text-[17px] text-ink">Centro</span>
          <span className="flex items-center gap-2 text-[17px] text-muted">
            <span className="text-faint">
              <HomeIcon />
            </span>
            Inicio
          </span>
        </div>
        {row(2)}
        {row(3)}
      </div>
      <div className="mt-2 flex items-start justify-between gap-4 px-4">
        <p className="text-[13px] text-muted">
          Solo en el móvil. Inicio va siempre en el centro y lo que no esté en la barra sale en «Más».
        </p>
        {custom && (
          <button
            onClick={() => setPrefs.mutate({ tab_bar: [] })}
            className="shrink-0 text-[13px] text-accent active:opacity-60"
          >
            Restablecer
          </button>
        )}
      </div>

      <AnimatePresence>
        {editing && (
          <Popover
            anchor={editing.anchor}
            onClose={() => setEditing(null)}
            label={`Hueco ${POSITIONS[editing.index].toLowerCase()}`}
            width={250}
          >
            <div className="max-h-[60dvh] overflow-y-auto py-1">
              {slots[editing.index] === "more" && (
                <p className="px-4 pb-1 pt-2 text-[13px] text-muted">«Más» no se puede quitar: elige con qué cambiarlo de sitio.</p>
              )}
              {options.map((tab) => {
                const at = slots.indexOf(tab.id);
                const current = at === editing.index;
                return (
                  <button
                    key={tab.id}
                    onClick={() => {
                      if (!current) assign(editing.index, tab.id);
                      setEditing(null);
                    }}
                    className="flex min-h-11 w-full items-center gap-3 px-4 text-left text-[17px] text-ink transition-colors active:bg-fill"
                  >
                    <span className="text-accent [&>svg]:size-5">{tab.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{tab.name}</span>
                    {current ? (
                      <CheckIcon width={16} height={16} className="text-accent" />
                    ) : (
                      at !== -1 && <span className="text-[13px] text-muted">{POSITIONS[at]}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </Popover>
        )}
      </AnimatePresence>
    </>
  );
}
