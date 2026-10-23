import { useEffect, useState, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { usePreferences } from "../../hooks/usePreferences";
import { isWide, useUI, type View } from "../../stores/uiStore";
import {
  ArchiveIcon,
  BookIcon,
  CardIcon,
  ChevronRight,
  FolderIcon,
  GearIcon,
  BoardIcon,
  GradeIcon,
  HomeIcon,
  NewsIcon,
  RingIcon,
  SidebarIcon,
} from "../icons";

const EXPANDED_KEY = "hub-menu-expanded";
const readExpanded = (): View[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? "null");
    if (Array.isArray(saved)) return saved;
  } catch {
    /* almacenamiento no disponible o dato corrupto */
  }
  return ["school"]; // la primera vez, Escolar desplegado para que se vea "Notas"
};

interface Item {
  view: View;
  label: string;
  icon: ReactNode;
  /** Apartados que cuelgan de este; el área se puede contraer y desplegar. */
  children?: Item[];
}

/** Secciones del menú lateral. Para añadir un área nueva basta con sumar
 *  una entrada aquí (o un `children` dentro de un área) y su vista en App.tsx. */
export const SECTIONS: { title?: string; items: Item[] }[] = [
  { items: [{ view: "dashboard", label: "Inicio", icon: <HomeIcon /> }] },
  {
    title: "Áreas",
    items: [
      {
        view: "school",
        label: "Escolar",
        icon: <BookIcon />,
        children: [
          { view: "grades", label: "Notas", icon: <GradeIcon width={17} height={17} /> },
          { view: "taskboard", label: "Centro de tareas", icon: <BoardIcon width={17} height={17} /> },
        ],
      },
      { view: "subscriptions", label: "Suscripciones", icon: <CardIcon /> },
      { view: "news", label: "Noticias", icon: <NewsIcon /> },
      { view: "projects", label: "Proyectos", icon: <FolderIcon /> },
      { view: "habits", label: "Hábitos", icon: <RingIcon /> },
    ],
  },
  {
    title: "General",
    items: [
      { view: "archive", label: "Tareas completadas", icon: <ArchiveIcon /> },
      { view: "settings", label: "Ajustes", icon: <GearIcon /> },
    ],
  },
];

/** Las áreas se pueden reordenar desde Ajustes (con sus apartados dentro);
 *  Inicio va siempre arriba y la sección General, siempre abajo. */
export const AREAS = SECTIONS.find((s) => s.title === "Áreas")!.items;

/** Las áreas en el orden guardado; las que no estén en él (nuevas), al final. */
export const orderAreas = (order: string[]) => {
  const rank = (item: Item) => {
    const i = order.indexOf(item.view);
    return i === -1 ? order.length + AREAS.indexOf(item) : i;
  };
  return [...AREAS].sort((a, b) => rank(a) - rank(b));
};

export function MenuButton() {
  const { sidebarOpen, setSidebarOpen } = useUI();
  return (
    <button
      onClick={() => setSidebarOpen(!sidebarOpen)}
      aria-label={sidebarOpen ? "Ocultar menú" : "Mostrar menú"}
      aria-expanded={sidebarOpen}
      className="grid size-10 place-items-center rounded-full text-accent transition hover:bg-fill active:opacity-60"
    >
      <SidebarIcon width={22} height={22} />
    </button>
  );
}

export function Sidebar() {
  const { view, setView, sidebarOpen, setSidebarOpen } = useUI();
  const order = usePreferences().data?.menu_order ?? [];
  const sections = SECTIONS.map((section) =>
    section.title === "Áreas" ? { ...section, items: orderAreas(order) } : section,
  );

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !isWide() && setSidebarOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sidebarOpen, setSidebarOpen]);

  // Áreas desplegadas (se recuerda entre visitas). Si el apartado abierto
  // cuelga de un área, esa área se muestra desplegada.
  const [expanded, setExpanded] = useState<View[]>(readExpanded);
  const toggle = (area: View) =>
    setExpanded((old) => {
      const next = old.includes(area) ? old.filter((v) => v !== area) : [...old, area];
      try {
        localStorage.setItem(EXPANDED_KEY, JSON.stringify(next));
      } catch {
        /* almacenamiento no disponible */
      }
      return next;
    });
  useEffect(() => {
    const parent = SECTIONS.flatMap((s) => s.items).find((i) => i.children?.some((c) => c.view === view));
    if (parent) setExpanded((old) => (old.includes(parent.view) ? old : [...old, parent.view]));
  }, [view]);

  const go = (target: View) => {
    setView(target);
    if (!isWide()) setSidebarOpen(false);
  };

  // Al cruzar entre ventana ancha y estrecha el menú pasa a su estado natural
  // (abierto al lado del contenido / cerrado), para no quedarse tapándolo.
  useEffect(() => {
    const mq = matchMedia("(min-width: 1024px)");
    const onChange = () => setSidebarOpen(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [setSidebarOpen]);

  return (
    <>
      {/* Velo: solo en pantallas estrechas, donde el menú cubre el contenido */}
      <div
        onClick={() => setSidebarOpen(false)}
        className={cn(
          "fixed inset-0 z-40 bg-black/30 transition-opacity duration-300 lg:hidden",
          sidebarOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      {/* Opaco y sin desenfoque: translúcido, el título grande de Inicio y el
          borde de la pantalla se veían difuminados detrás de la parte de
          arriba (sobre todo en la app instalada, que llega bajo la hora). */}
      <aside
        inert={!sidebarOpen}
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-72 shrink-0 flex-col border-r border-line bg-surface",
          "pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)]",
          "transition-[translate,margin,opacity,visibility] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
          // lg:left-auto: con `left-0`, un elemento sticky se queda pegado al
          // borde izquierdo aunque el margen negativo intente sacarlo.
          "lg:sticky lg:left-auto lg:top-0 lg:z-auto lg:h-dvh lg:translate-x-0 lg:bg-transparent",
          // Cerrado no basta con sacarlo de la pantalla: se oculta de verdad
          // (al acabar la animación) para que no quede texto pintado encima.
          sidebarOpen ? "visible translate-x-0 opacity-100 lg:ml-0" : "invisible -translate-x-full opacity-0 lg:-ml-72",
        )}
      >
        <div className="flex h-14 items-center justify-between px-3">
          <span className="px-2 text-[22px] font-bold tracking-tight text-ink">HUB</span>
          <MenuButton />
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-6 pt-2">
          {sections.map((section, i) => (
            <div key={i}>
              {section.title && (
                <h3 className="mb-1 px-3 text-[13px] font-semibold text-muted">{section.title}</h3>
              )}
              {section.items.map((item) => {
                const active = view === item.view;
                const open = !!item.children && expanded.includes(item.view);
                return (
                  <div key={item.view}>
                    <div
                      className={cn(
                        "flex items-center rounded-xl transition",
                        active ? "bg-accent text-white" : "text-ink hover:bg-fill",
                      )}
                    >
                      <button
                        onClick={() => {
                          go(item.view);
                          if (item.children && !open) toggle(item.view);
                        }}
                        aria-current={active ? "page" : undefined}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] active:opacity-60"
                      >
                        <span className={active ? "text-white" : "text-accent"}>{item.icon}</span>
                        {item.label}
                      </button>
                      {item.children && (
                        <button
                          onClick={() => toggle(item.view)}
                          aria-label={`${open ? "Contraer" : "Expandir"} ${item.label}`}
                          aria-expanded={open}
                          className={cn(
                            "mr-1 grid size-8 shrink-0 place-items-center rounded-lg active:opacity-60",
                            active ? "text-white" : "text-muted",
                          )}
                        >
                          <ChevronRight
                            width={16}
                            height={16}
                            className={cn("transition-transform duration-200", open && "rotate-90")}
                          />
                        </button>
                      )}
                    </div>

                    {/* Apartados que cuelgan de esta área */}
                    {open &&
                      item.children!.map((child) => (
                        <button
                          key={child.view}
                          onClick={() => go(child.view)}
                          aria-current={view === child.view ? "page" : undefined}
                          className={cn(
                            "mt-0.5 flex w-full items-center gap-3 rounded-xl py-2 pl-10 pr-3 text-left text-[15px] transition active:opacity-60",
                            view === child.view ? "bg-accent text-white" : "text-ink hover:bg-fill",
                          )}
                        >
                          <span className={view === child.view ? "text-white" : "text-accent"}>{child.icon}</span>
                          {child.label}
                        </button>
                      ))}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}
