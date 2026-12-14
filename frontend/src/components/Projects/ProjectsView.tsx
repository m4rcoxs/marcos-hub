import { motion, useReducedMotion } from "motion/react";
import { AreaIcon } from "../Menu/Menu";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useProjectActions, useProjects } from "../../hooks/useProjects";
import { cn } from "../../lib/cn";
import { EASE, useAppOpen } from "../../lib/motion";
import { CountUp } from "../CountUp";
import { colorAttrs } from "../../lib/colors";
import { titleOf } from "../../lib/routes";
import { TASK_COLORS } from "../../lib/taskDays";
import type { Project, ProjectItem, ProjectItemKind, ProjectStatus } from "../../lib/types";
import { showToast } from "../../stores/toastStore";
import { useUI } from "../../stores/uiStore";
import {
  ArrowUpRight,
  ChevronLeft,
  CopyIcon,
  FolderIcon,
  LinkIcon,
  MailIcon,
  NoteIcon,
  PhoneIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
} from "../icons";
import { useConfirmDelete } from "../Popover";
import { Segmented } from "../Segmented";
import { SkeletonRows } from "../Splash";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";
import { ColorDots } from "../TodoList/ColorDots";

const STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: "active", label: "En curso" },
  { value: "paused", label: "En pausa" },
  { value: "done", label: "Terminado" },
];
// Etiqueta del estado en la tarjeta: en curso en azul, en pausa en gris y
// terminado en verde (lo eligió Marcos).
const STATUS_CHIP: Record<ProjectStatus, string> = {
  active: "bg-event-soft text-event",
  paused: "bg-fill text-muted",
  done: "bg-success-soft text-success",
};
const STATUS_ORDER: Record<ProjectStatus, number> = { active: 0, paused: 1, done: 2 };
const NEW_NAME = "Nuevo proyecto";

/** Cómo se presenta cada tipo de línea de la ficha. */
const KINDS: Record<
  ProjectItemKind,
  { title: string; add: string; label: string; placeholder: string; icon: ReactNode; input: "url" | "email" | "tel" | "text" }
> = {
  link: { title: "Enlaces", add: "Añadir enlace", label: "Enlace", placeholder: "https://…", icon: <LinkIcon />, input: "url" },
  email: { title: "Correos", add: "Añadir correo", label: "Correo", placeholder: "nombre@correo.com", icon: <MailIcon />, input: "email" },
  phone: { title: "Teléfonos", add: "Añadir teléfono", label: "Teléfono", placeholder: "+34 600 000 000", icon: <PhoneIcon />, input: "tel" },
  text: { title: "Otros datos", add: "Añadir dato", label: "Dato", placeholder: "Usuario, código, dirección…", icon: <NoteIcon />, input: "text" },
};

const COUNT: Record<ProjectItemKind, [string, string]> = {
  link: ["enlace", "enlaces"],
  email: ["correo", "correos"],
  phone: ["teléfono", "teléfonos"],
  text: ["dato", "datos"],
};

// El proyecto recién creado abre su ficha con el nombre listo para escribir.
let freshProjectId: number | null = null;

/** "https://www.github.com/marcos/app" → "github.com/marcos/app" */
const prettyUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
/** Solo se enlaza lo que es http(s): el servidor ya lo exige, esto es por si acaso. */
const isWebUrl = (url: string) => /^https?:\/\//i.test(url);
const newId = () => Math.random().toString(36).slice(2, 10);

/** Proyectos: una ficha por proyecto. Sin ficha abierta, la cuadrícula. */
export function ProjectsView() {
  const projectId = useUI((s) => s.projectId);
  return projectId === null ? <ProjectGrid /> : <ProjectDetail id={projectId} />;
}

// ── Cuadrícula ──────────────────────────────────────────────────────
function ProjectGrid() {
  const { data, isLoading } = useProjects();
  const { add } = useProjectActions();
  const openProject = useUI((s) => s.openProject);
  // En curso primero; lo terminado, al final.
  const projects = [...(data ?? [])].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);

  const create = () => {
    const used = new Set(projects.map((p) => p.color));
    const color = TASK_COLORS.find((c) => !used.has(c.value))?.value ?? "orange";
    add.mutate(
      { name: NEW_NAME, color },
      {
        onSuccess: (project) => {
          freshProjectId = project.id;
          openProject(project.id);
        },
      },
    );
  };

  return (
    <div className="mx-auto max-w-5xl">
      <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">
        {projects.length > 0 ? `${projects.filter((p) => p.status === "active").length} en curso` : "Áreas"}
      </p>
      <h1 className="mb-6 flex items-center gap-3 text-[34px] font-bold leading-tight tracking-tight text-ink"><AreaIcon view="projects" size="lg" />Proyectos</h1>

      {isLoading ? (
        <div className="card">
          <SkeletonRows />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((project) => (
            <ProjectCard key={project.id} project={project} onOpen={() => openProject(project.id)} />
          ))}
          <button
            onClick={create}
            disabled={add.isPending}
            className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-[22px] border-2 border-dashed border-line text-[15px] font-semibold text-accent transition-colors active:bg-fill pointer-fine:hover:bg-surface/60"
          >
            <span className="grid size-10 place-items-center rounded-full bg-accent-soft">
              <PlusIcon width={22} height={22} />
            </span>
            Nuevo proyecto
          </button>
        </div>
      )}

      {!isLoading && projects.length === 0 && (
        <p className="mt-6 text-center text-[15px] text-muted">
          Cada proyecto tiene su ficha: progreso, enlaces, correos y lo que necesites tener a mano.
        </p>
      )}
    </div>
  );
}

function ProjectCard({ project, onOpen }: { project: Project; onOpen: () => void }) {
  // "3 enlaces · 1 correo"
  const counts = (Object.keys(COUNT) as ProjectItemKind[])
    .map((kind) => [kind, project.items.filter((i) => i.value && i.kind === kind).length] as const)
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => `${n} ${COUNT[kind][n === 1 ? 0 : 1]}`);
  const status = STATUSES.find((s) => s.value === project.status)!;

  return (
    <section
      {...colorAttrs(project.color)}
      className={cn(
        "card relative isolate flex min-h-40 flex-col gap-3 transition-shadow pointer-fine:hover:shadow-[0_6px_24px_rgb(0_0_0/0.08)]",
        project.status === "done" && "opacity-70",
      )}
    >
      {/* Toda la tarjeta abre la ficha; el enlace principal va por encima. */}
      <button onClick={onOpen} aria-label={`Abrir ${project.name}`} className="absolute inset-0 z-0 rounded-[inherit]" />

      <div className="pointer-events-none flex items-start gap-2.5">
        <span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-[var(--tc-solid)]" />
        <h2 className="line-clamp-2 min-w-0 flex-1 text-[17px] font-semibold leading-snug text-ink">{project.name}</h2>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold", STATUS_CHIP[project.status])}>
          {status.label}
        </span>
      </div>

      {project.description && (
        <p className="pointer-events-none line-clamp-2 text-[15px] leading-snug text-muted">{project.description}</p>
      )}

      <div className="pointer-events-none mt-auto">
        {counts.length > 0 && (
          <p className="mb-1.5 truncate text-[13px] font-medium tabular-nums text-muted">{counts.join(" · ")}</p>
        )}
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <ProgressBar value={project.progress} />
          </div>
          <span className="shrink-0 whitespace-nowrap text-[13px] font-semibold tabular-nums text-[var(--tc)]">
            <CountUp value={project.progress} format={(n) => `${Math.round(n)} %`} />
          </span>
        </div>
      </div>

      {project.url && isWebUrl(project.url) && (
        <a
          href={project.url}
          target="_blank"
          rel="noopener noreferrer"
          className="relative z-10 -mb-1 flex min-h-8 items-center gap-1.5 self-start text-[15px] text-accent active:opacity-60"
        >
          <span className="truncate">{prettyUrl(project.url)}</span>
          <ArrowUpRight width={15} height={15} className="shrink-0" />
        </a>
      )}
    </section>
  );
}

function ProgressBar({ value, thick }: { value: number; thick?: boolean }) {
  const reduceMotion = useReducedMotion();
  const open = useAppOpen(); // se llena al verse, no detrás de la pantalla de carga
  return (
    <div
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn("overflow-hidden rounded-full bg-[var(--tc-solid)]/15", thick ? "h-3" : "h-2")}
    >
      <motion.div
        className="h-full rounded-full bg-[var(--tc-solid)]"
        initial={{ width: reduceMotion ? `${value}%` : "0%" }}
        animate={{ width: `${open ? value : 0}%` }}
        // La gruesa es el deslizador de la ficha: sigue al dedo como antes.
        transition={reduceMotion ? { duration: 0 } : thick ? { type: "spring", bounce: 0, duration: 0.5 } : { duration: 0.6, ease: EASE }}
      />
    </div>
  );
}

// ── Ficha de un proyecto ────────────────────────────────────────────
function ProjectDetail({ id }: { id: number }) {
  const { data, isLoading } = useProjects();
  const { edit, remove } = useProjectActions();
  const openProject = useUI((s) => s.openProject);
  const confirmDelete = useConfirmDelete();
  const project = data?.find((p) => p.id === id);

  // La pestaña del navegador lleva el nombre del proyecto.
  useEffect(() => {
    if (project) document.title = `${project.name} · Marcos HUB`;
    return () => {
      document.title = titleOf("projects");
    };
  }, [project?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = (
    <button
      onClick={() => openProject(null)}
      className="-ml-1.5 mb-2 flex min-h-11 items-center text-[17px] text-accent active:opacity-60"
    >
      <ChevronLeft width={22} height={22} />
      Proyectos
    </button>
  );

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl">
        {back}
        <div className="card">
          <SkeletonRows />
        </div>
      </div>
    );
  }
  if (!project) {
    return (
      <div className="mx-auto max-w-3xl">
        {back}
        <div className="card py-10 text-center">
          <FolderIcon width={28} height={28} className="mx-auto text-faint" />
          <p className="mt-2 text-[17px] font-semibold text-ink">Este proyecto ya no existe</p>
        </div>
      </div>
    );
  }

  const change = (changes: Partial<Omit<Project, "id">>) => edit.mutate({ id: project.id, ...changes });

  return (
    <div {...colorAttrs(project.color)} className="mx-auto max-w-3xl">
      {back}
      <TitleField project={project} onCommit={(name) => change({ name })} />

      <div className="mb-5 mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <Segmented label="Estado del proyecto" options={STATUSES} value={project.status} onChange={(status) => change({ status })} />
        <ColorDots custom label="Color del proyecto" value={project.color} onChange={(color) => change({ color })} />
      </div>

      <div className="space-y-10">
        <section className="section space-y-4">
          <ProgressField value={project.progress} onCommit={(progress) => change({ progress })} />
          <MainLink url={project.url} onCommit={(url) => change({ url })} />
        </section>

        <section className="section">
          <h2 className="mb-2 text-[20px] font-bold tracking-tight text-ink">Descripción</h2>
          <Description value={project.description} onCommit={(description) => change({ description })} />
        </section>

        <ItemsCard project={project} onItems={(items) => change({ items })} />

        <section className="card p-0">
          <button
            onClick={(e) =>
              confirmDelete.ask(e.currentTarget, {
                title: `¿Eliminar «${project.name}»?`,
                message: "Se borrará la ficha entera, con sus enlaces y contactos.",
                onConfirm: () => {
                  remove.mutate(project.id);
                  openProject(null, { replace: true });
                },
              })
            }
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-[inherit] text-[17px] text-danger transition-colors active:bg-fill pointer-fine:hover:bg-fill/60"
          >
            <TrashIcon width={19} height={19} />
            Eliminar proyecto
          </button>
        </section>
      </div>

      {confirmDelete.dialog}
    </div>
  );
}

/** El nombre, como título grande que se edita en su sitio. */
function TitleField({ project, onCommit }: { project: Project; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState(project.name);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setDraft(project.name), [project.name]);
  useAutoHeight(ref, draft);
  useEffect(() => {
    if (freshProjectId === project.id) {
      freshProjectId = null;
      ref.current?.focus();
      ref.current?.select();
    }
  }, [project.id]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={draft}
      aria-label="Nombre del proyecto"
      data-large-text
      maxLength={120}
      onChange={(e) => setDraft(e.target.value.replace(/\n/g, ""))}
      onBlur={() => {
        const next = draft.trim();
        if (next && next !== project.name) onCommit(next);
        else setDraft(project.name);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className="-mx-2 block w-[calc(100%+1rem)] resize-none overflow-hidden rounded-xl bg-transparent px-2 text-[34px] font-bold leading-tight tracking-tight text-ink outline-none focus:bg-fill/60"
    />
  );
}

/** Un textarea que crece con lo que se escribe. */
function useAutoHeight(ref: React.RefObject<HTMLTextAreaElement | null>, value: string) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [ref, value]);
}

/** Barra de progreso con su deslizador; se guarda al soltarlo. */
function ProgressField({ value, onCommit }: { value: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  // Mientras se arrastra solo cambia la pantalla; medio segundo quieto y se guarda.
  useEffect(() => {
    if (draft === value) return;
    const timer = setTimeout(() => onCommit(draft), 500);
    return () => clearTimeout(timer);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-[20px] font-bold tracking-tight text-ink">Progreso</h2>
        <span className="text-[28px] font-bold tabular-nums tracking-tight text-[var(--tc)]">{draft} %</span>
      </div>
      {/* La barra es el propio deslizador: un input range invisible encima
          (teclado y lectores de pantalla incluidos) y la bolita dibujada. */}
      <div className="relative flex h-11 items-center">
        <div className="w-full">
          <ProgressBar value={draft} thick />
        </div>
        <span
          aria-hidden
          style={{ left: `calc(${draft}% - ${(draft / 100) * 28}px)` }}
          className="pointer-events-none absolute size-7 rounded-full border border-black/5 bg-white shadow-[0_2px_8px_rgb(0_0_0/0.25)]"
        />
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={draft}
          aria-label="Progreso del proyecto"
          aria-valuetext={`${draft} %`}
          onChange={(e) => setDraft(Number(e.target.value))}
          className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
    </div>
  );
}

/** El enlace directo del proyecto: un botón grande para abrirlo; el campo
 *  para escribirlo solo sale si aún no hay enlace o al pulsar "Cambiar". */
function MainLink({ url, onCommit }: { url: string; onCommit: (url: string) => void }) {
  const [draft, setDraft] = useState(url);
  const [editing, setEditing] = useState(false);
  useEffect(() => setDraft(url), [url]);
  const hasLink = !!url && isWebUrl(url);

  return (
    <div className="border-t border-line pt-4">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">Enlace principal</h2>
        {hasLink && !editing && (
          <button onClick={() => setEditing(true)} className="text-[15px] text-accent active:opacity-60">
            Cambiar
          </button>
        )}
      </div>
      {hasLink && !editing && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="mb-2 flex min-h-12 items-center gap-3 rounded-xl bg-[var(--tc-soft)] px-3.5 text-[var(--tc)] transition active:opacity-70"
        >
          <LinkIcon width={20} height={20} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate text-[17px] font-semibold">{prettyUrl(url)}</span>
          <span className="flex shrink-0 items-center gap-0.5 text-[15px] font-semibold">
            Abrir
            <ArrowUpRight width={16} height={16} />
          </span>
        </a>
      )}
      {(!hasLink || editing) && (
        <input
          value={draft}
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={editing}
          placeholder="Pega aquí el enlace del proyecto"
          aria-label="Enlace principal"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft.trim() !== url) onCommit(draft.trim());
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setDraft(url);
              setEditing(false);
            }
          }}
          className="w-full rounded-lg bg-fill/60 px-3 py-2 text-[15px] text-ink outline-none ring-accent placeholder:text-muted focus:ring-2"
        />
      )}
    </div>
  );
}

function Description({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setDraft(value), [value]);
  useAutoHeight(ref, draft);

  return (
    <textarea
      ref={ref}
      rows={3}
      value={draft}
      maxLength={5000}
      aria-label="Descripción del proyecto"
      placeholder="¿De qué va? Objetivos, ideas, próximos pasos…"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() !== value && onCommit(draft.trim())}
      className="-mx-2 block min-h-20 w-[calc(100%+1rem)] resize-none overflow-hidden rounded-lg bg-transparent px-2 py-1 text-[15px] leading-relaxed text-ink outline-none placeholder:text-muted focus:bg-fill/60"
    />
  );
}

// ── Enlaces, correos, teléfonos y datos ─────────────────────────────
function ItemsCard({ project, onItems }: { project: Project; onItems: (items: ProjectItem[]) => void }) {
  const confirmDelete = useConfirmDelete();
  // La línea recién añadida pone el foco en su valor.
  const [focusId, setFocusId] = useState<string | null>(null);
  const items = project.items;
  // La lista más reciente, también la que aún no se ha pintado: dos cambios
  // seguidos (salir de una línea vacía, que se quita, y pulsar "Añadir")
  // deben encadenarse, no partir cada uno de la lista de antes.
  const latest = useRef(items);
  latest.current = items;
  const commit = (next: ProjectItem[]) => {
    latest.current = next;
    onItems(next);
  };

  const update = (id: string, changes: Partial<ProjectItem>) =>
    commit(latest.current.map((i) => (i.id === id ? { ...i, ...changes } : i)));
  const drop = (item: ProjectItem) => {
    const index = latest.current.findIndex((i) => i.id === item.id);
    commit(latest.current.filter((i) => i.id !== item.id));
    if (!item.value && !item.label) return; // vacía: ni aviso ni deshacer
    showToast(`${KINDS[item.kind].label} eliminado`, () => {
      // Vuelve a su sitio, con lo que haya en ese momento.
      const now = latest.current;
      commit([...now.slice(0, index), item, ...now.slice(index)]);
    });
  };

  return (
    <section className="section">
      <h2 className="mb-1 text-[20px] font-bold tracking-tight text-ink">Enlaces y contacto</h2>
      <div className="divide-y divide-line">
        {(Object.keys(KINDS) as ProjectItemKind[]).map((kind) => {
          const rows = items.filter((i) => i.kind === kind);
          return (
            <div key={kind} className="py-3 first:pt-2 last:pb-0">
              {rows.length > 0 && (
                <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wide text-muted">{KINDS[kind].title}</h3>
              )}
              <ul>
                {rows.map((item) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    autoFocus={item.id === focusId}
                    onChange={(changes) => update(item.id, changes)}
                    onEmpty={() => drop(item)}
                    onDelete={(from) =>
                      confirmDelete.ask(from, {
                        title: `¿Eliminar ${item.label ? `«${item.label}»` : KINDS[kind].label.toLowerCase()}?`,
                        message: item.value || undefined,
                        onConfirm: () => drop(item),
                      })
                    }
                  />
                ))}
              </ul>
              <button
                onClick={() => {
                  const item = { id: newId(), kind, label: "", value: "" };
                  setFocusId(item.id);
                  commit([...latest.current, item]);
                }}
                className="flex min-h-10 items-center gap-2.5 text-[15px] text-accent active:opacity-60"
              >
                <span className="grid size-6 place-items-center">{KINDS[kind].icon}</span>
                {KINDS[kind].add}
              </button>
            </div>
          );
        })}
      </div>
      {confirmDelete.dialog}
    </section>
  );
}

function ItemRow({
  item,
  autoFocus,
  onChange,
  onEmpty,
  onDelete,
}: {
  item: ProjectItem;
  autoFocus: boolean;
  onChange: (changes: Partial<ProjectItem>) => void;
  onEmpty: () => void;
  onDelete: (from: Element) => void;
}) {
  const kind = KINDS[item.kind];
  const [label, setLabel] = useState(item.label);
  const [value, setValue] = useState(item.value);
  const valueRef = useRef<HTMLInputElement>(null);
  useEffect(() => setLabel(item.label), [item.label]);
  useEffect(() => setValue(item.value), [item.value]);
  useEffect(() => {
    if (autoFocus) valueRef.current?.focus();
  }, [autoFocus]);
  // En el móvil, deslizar a la izquierda pide borrarla (la ✕ sigue para el ordenador).
  const swipe = useSwipeActions<HTMLDivElement>({ onLeft: onDelete });

  const leave = (e: React.FocusEvent) => {
    // Salir de la línea entera (no de un campo al otro) sin escribir nada la quita.
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (!label.trim() && !value.trim()) onEmpty();
  };
  const action = actionFor(item);

  return (
    // isolate: sin él, Safari no recorta bien la fila mientras se desliza.
    <li className="relative isolate overflow-hidden">
      {swipe.touch && <SwipeBackdrop x={swipe.x} remove className="" />}
      <motion.div
        ref={swipe.ref}
        style={{ x: swipe.x }}
        onBlur={leave}
        className="group relative flex items-center gap-2 bg-surface py-1.5"
      >
        <div className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-3">
          <input
            value={label}
            maxLength={80}
            aria-label={`Nombre del ${kind.label.toLowerCase()}`}
            placeholder={kind.label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() => label.trim() !== item.label && onChange({ label: label.trim() })}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="rounded-md bg-transparent px-1 py-0.5 text-[13px] font-medium text-muted outline-none placeholder:text-faint focus:bg-fill/60 sm:w-32 sm:shrink-0 sm:text-[15px]"
          />
          <input
            ref={valueRef}
            value={value}
            type={kind.input}
            inputMode={kind.input === "text" ? undefined : kind.input}
            autoCapitalize={kind.input === "text" ? undefined : "none"}
            autoCorrect={kind.input === "text" ? undefined : "off"}
            spellCheck={kind.input === "text"}
            maxLength={2000}
            aria-label={label || kind.label}
            placeholder={kind.placeholder}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => value.trim() !== item.value && onChange({ value: value.trim() })}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-0.5 text-[15px] text-ink outline-none placeholder:text-faint focus:bg-fill/60"
          />
        </div>

        {action &&
          (action.href ? (
            <a
              href={action.href}
              target={action.external ? "_blank" : undefined}
              rel={action.external ? "noopener noreferrer" : undefined}
              aria-label={action.label}
              title={action.label}
              className={actionButton}
            >
              {action.icon}
            </a>
          ) : (
            <button onClick={action.copy} aria-label={action.label} title={action.label} className={actionButton}>
              {action.icon}
            </button>
          ))}
        <button
          onClick={(e) => onDelete(e.currentTarget)}
          aria-label={`Borrar ${label || kind.label.toLowerCase()}`}
          className="grid w-6 shrink-0 place-items-center text-faint transition hover:text-danger pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus:opacity-100"
        >
          <XIcon width={16} height={16} />
        </button>
      </motion.div>
    </li>
  );
}

const actionButton =
  "grid size-9 shrink-0 place-items-center rounded-full bg-[var(--tc-soft)] text-[var(--tc)] transition active:scale-90";

/** El botón de cada línea: abrir el enlace, escribir el correo, llamar o copiar el dato. */
function actionFor(item: ProjectItem) {
  const value = item.value.trim();
  if (!value) return null;
  switch (item.kind) {
    case "link":
      return isWebUrl(value)
        ? { href: value, external: true, label: "Abrir enlace", icon: <ArrowUpRight width={17} height={17} /> }
        : null;
    case "email":
      return { href: `mailto:${encodeURIComponent(value).replace("%40", "@")}`, label: "Escribir correo", icon: <MailIcon width={17} height={17} /> };
    case "phone":
      return { href: `tel:${value.replace(/[^\d+]/g, "")}`, label: "Llamar", icon: <PhoneIcon width={17} height={17} /> };
    case "text":
      return {
        href: undefined,
        label: "Copiar",
        icon: <CopyIcon width={17} height={17} />,
        copy: () => {
          navigator.clipboard
            .writeText(value)
            .then(() => showToast("Copiado"))
            .catch(() => showToast("No se ha podido copiar"));
        },
      };
  }
}
