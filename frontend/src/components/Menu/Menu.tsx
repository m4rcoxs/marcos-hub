import { useEffect, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { usePreferences } from "../../hooks/usePreferences";
import { isWide, useUI, type View } from "../../stores/uiStore";
import {
  AidIcon,
  BookIcon,
  CardIcon,
  FolderIcon,
  GearIcon,
  BoardIcon,
  ChecklistIcon,
  GradeIcon,
  HomeIcon,
  NewsIcon,
  RingIcon,
  SidebarIcon,
} from "../icons";

interface Item {
  view: View;
  label: string;
  icon: ReactNode;
  /** Color del área (los del sistema de iOS): su icono va en un cuadradito
   *  de ese color, como en Ajustes del iPhone, en el menú, en los títulos y
   *  en los widgets de Inicio. Solo ahí: los fondos siguen neutros. */
  color: string;
  /** Apartados que cuelgan de este (siempre a la vista, colgando de su icono). */
  children?: Item[];
}

const ORANGE = "#ff9500";

/** Secciones del menú lateral. Para añadir un área nueva basta con sumar
 *  una entrada aquí (o un `children` dentro de un área) y su vista en App.tsx. */
export const SECTIONS: { title?: string; items: Item[] }[] = [
  { items: [{ view: "dashboard", label: "Inicio", icon: <HomeIcon />, color: "var(--color-accent)" }] },
  {
    title: "Áreas",
    items: [
      {
        view: "school",
        label: "Escolar",
        icon: <BookIcon />,
        color: ORANGE,
        children: [
          { view: "grades", label: "Notas", icon: <GradeIcon />, color: ORANGE },
          { view: "tasks", label: "Centro de tareas", icon: <ChecklistIcon />, color: ORANGE },
          { view: "taskboard", label: "Tablero", icon: <BoardIcon />, color: ORANGE },
        ],
      },
      { view: "subscriptions", label: "Suscripciones", icon: <CardIcon />, color: "#af52de" },
      { view: "news", label: "Noticias", icon: <NewsIcon />, color: "#ff3b30" },
      { view: "projects", label: "Proyectos", icon: <FolderIcon />, color: "#30b0c7" },
      { view: "habits", label: "Hábitos", icon: <RingIcon />, color: "#34c759" },
      { view: "aids", label: "Ayudas", icon: <AidIcon />, color: "#ffb300" },
    ],
  },
  {
    title: "General",
    items: [
      { view: "settings", label: "Ajustes", icon: <GearIcon />, color: "#8e8e93" },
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

const ALL = SECTIONS.flatMap((s) => s.items.flatMap((i) => [i, ...(i.children ?? [])]));
const SIZES = {
  sm: "size-5 rounded-[5px] [&>svg]:size-3.5",
  md: "size-7 rounded-[7px] [&>svg]:size-[18px]",
  lg: "size-9 rounded-[9px] [&>svg]:size-[23px]",
};

/** El icono de un área en su cuadradito de color. */
export function AreaIcon({ view, size = "md", className }: { view: View; size?: keyof typeof SIZES; className?: string }) {
  const item = ALL.find((i) => i.view === view);
  if (!item) return null;
  return (
    <span
      aria-hidden
      style={{ background: item.color }}
      className={cn("grid shrink-0 place-items-center text-white [&>svg]:stroke-[1.9]", SIZES[size], className)}
    >
      {item.icon}
    </span>
  );
}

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
                return (
                  <div key={item.view}>
                    <div
                      className={cn(
                        "flex items-center rounded-xl transition",
                        active ? "bg-accent text-white" : "text-ink hover:bg-fill",
                      )}
                    >
                      <button
                        onClick={() => go(item.view)}
                        aria-current={active ? "page" : undefined}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] active:opacity-60"
                      >
                        <AreaIcon view={item.view} className={cn(active && "ring-1 ring-white/80")} />
                        {item.label}
                      </button>
                    </div>

                    {/* Apartados que cuelgan de esta área, siempre a la vista
                        (Marcos no quería tener que desplegarla): unos hilos
                        bajan del icono del área y se curvan hasta cada uno. */}
                    {item.children?.map((child, index, list) => (
                      <div key={child.view} className="relative ml-[26px] pt-0.5">
                        {/* El hilo sigue hacia el siguiente apartado… */}
                        {index < list.length - 1 && (
                          <span aria-hidden className="absolute inset-y-0 left-0 border-l-[1.5px] border-accent/35" />
                        )}
                        {/* …y se curva hasta este. El primero sale del icono. */}
                        <span
                          aria-hidden
                          className={cn(
                            "absolute bottom-1/2 left-0 w-3 rounded-bl-[9px] border-b-[1.5px] border-l-[1.5px] border-accent/35",
                            index === 0 ? "-top-[9px]" : "top-0",
                          )}
                        />
                        <button
                          onClick={() => go(child.view)}
                          aria-current={view === child.view ? "page" : undefined}
                          className={cn(
                            "ml-4 flex w-[calc(100%-1rem)] items-center gap-3 rounded-xl px-2.5 py-2 text-left text-[15px] transition active:opacity-60",
                            view === child.view ? "bg-accent text-white" : "text-ink hover:bg-fill",
                          )}
                        >
                          <AreaIcon view={child.view} className={cn(view === child.view && "ring-1 ring-white/80")} />
                          {child.label}
                        </button>
                      </div>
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
