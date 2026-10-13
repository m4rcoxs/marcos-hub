import { useEffect, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { isWide, useUI, type View } from "../../stores/uiStore";
import { ArchiveIcon, BookIcon, FolderIcon, GearIcon, HomeIcon, RingIcon, SidebarIcon } from "../icons";

interface Item {
  view: View;
  label: string;
  icon: ReactNode;
}

/** Secciones del menú lateral. Para añadir un área nueva basta con sumar
 *  una entrada aquí y su vista en App.tsx. */
export const SECTIONS: { title?: string; items: Item[] }[] = [
  { items: [{ view: "dashboard", label: "Inicio", icon: <HomeIcon /> }] },
  {
    title: "Áreas",
    items: [
      { view: "school", label: "Escolar", icon: <BookIcon /> },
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

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !isWide() && setSidebarOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sidebarOpen, setSidebarOpen]);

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

      <aside
        inert={!sidebarOpen}
        className={cn(
          "material fixed inset-y-0 left-0 z-50 flex w-72 shrink-0 flex-col border-r border-line",
          "pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)]",
          "transition-[translate,margin,opacity,visibility] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
          // lg:left-auto: con `left-0`, un elemento sticky se queda pegado al
          // borde izquierdo aunque el margen negativo intente sacarlo.
          "lg:sticky lg:left-auto lg:top-0 lg:z-auto lg:h-dvh lg:translate-x-0 lg:bg-transparent lg:backdrop-blur-none",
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
          {SECTIONS.map((section, i) => (
            <div key={i}>
              {section.title && (
                <h3 className="mb-1 px-3 text-[13px] font-semibold text-muted">{section.title}</h3>
              )}
              {section.items.map((item) => (
                <button
                  key={item.view}
                  onClick={() => {
                    setView(item.view);
                    if (!isWide()) setSidebarOpen(false);
                  }}
                  aria-current={view === item.view ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] transition active:opacity-60",
                    view === item.view ? "bg-accent text-white" : "text-ink hover:bg-fill",
                  )}
                >
                  <span className={view === item.view ? "text-white" : "text-accent"}>{item.icon}</span>
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}
