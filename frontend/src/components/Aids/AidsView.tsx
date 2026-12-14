import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AreaIcon } from "../Menu/Menu";
import { useState } from "react";
import { useAidActions, useAids } from "../../hooks/useAids";
import { useToday } from "../../hooks/useToday";
import { cn } from "../../lib/cn";
import { isoDate } from "../../lib/dates";
import type { Aid, AidCategory, AidStatus } from "../../lib/types";
import { DateChip } from "../TodoList/DateChip";
import { ArrowUpRight, CalendarIcon, CheckIcon, ChevronRight, XIcon } from "../icons";
import { useConfirmDelete } from "../Popover";
import { Segmented } from "../Segmented";
import { SkeletonRows } from "../Splash";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";

// Vivienda va con "Otras": son pocas y así el filtro cabe en el móvil.
type Filter = "all" | "becas" | "transporte" | "otras";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "becas", label: "Becas" },
  { value: "transporte", label: "Transporte" },
  { value: "otras", label: "Otras" },
];
const inFilter = (aid: Aid, filter: Filter) =>
  filter === "all" || aid.category === filter || (filter === "otras" && aid.category === "vivienda");

const STATUSES: { value: AidStatus; label: string }[] = [
  { value: "interesa", label: "Me interesa" },
  { value: "pedida", label: "Pedida" },
  { value: "concedida", label: "Concedida" },
];
const BADGE: Partial<Record<AidStatus, string>> = { interesa: "Me interesa", pedida: "Pedida", concedida: "Concedida" };

type Phase = "open" | "always" | "soon" | "waiting";
const GROUPS: { phase: Phase; title: string }[] = [
  { phase: "open", title: "Abiertas ahora" },
  { phase: "always", title: "Se piden cuando quieras" },
  { phase: "soon", title: "Abren pronto" },
  { phase: "waiting", title: "Esperando la próxima convocatoria" },
];

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre",
  "noviembre", "diciembre"];
const DAY_MS = 86_400_000;

const day = (iso: string) => new Date(`${iso}T00:00:00`);
const daysBetween = (from: string, to: string) => Math.round((day(to).getTime() - day(from).getTime()) / DAY_MS);
/** "18 dic" (y el año si no es este). */
const short = (iso: string, today: string) => {
  const d = day(iso);
  const text = d.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");
  return iso.slice(0, 4) === today.slice(0, 4) ? text : `${text} ${iso.slice(0, 4)}`;
};

/** En qué momento está su plazo, comparado con hoy. */
export function phaseOf(aid: Aid, today: string): Phase {
  if (aid.always_open) return "always";
  if (aid.closes && aid.closes >= today && (!aid.opens || aid.opens <= today)) return "open";
  if (aid.opens && aid.opens > today) return "soon";
  return "waiting";
}

/** Para ordenar las que esperan: cuánto falta para la fecha en que suele abrir (o cerrar). */
const untilNext = (aid: Aid, today: string) => {
  const ref = aid.opens ?? aid.closes;
  if (!ref) return 999;
  const t = day(today);
  let next = new Date(t.getFullYear(), Number(ref.slice(5, 7)) - 1, Number(ref.slice(8, 10)));
  // Si solía abrir hace poco (este año aún sin fecha), va la primera: puede estar a punto.
  if (next < t && t.getTime() - next.getTime() <= 45 * DAY_MS) return -1;
  if (next < t) next = new Date(t.getFullYear() + 1, next.getMonth(), next.getDate());
  return Math.round((next.getTime() - t.getTime()) / DAY_MS);
};

function sortGroup(phase: Phase, aids: Aid[], today: string) {
  const key = (a: Aid) =>
    phase === "open" ? a.closes! : phase === "soon" ? a.opens! : phase === "waiting" ? String(untilNext(a, today) + 1).padStart(3, "0") : "";
  return [...aids].sort((a, b) => key(a).localeCompare(key(b)) || a.position - b.position);
}

/** Lo que se ve a la derecha de cada ayuda: cuánto queda, cuándo abre… */
function Deadline({ aid, today }: { aid: Aid; today: string }) {
  const phase = phaseOf(aid, today);
  if (phase === "open") {
    const left = daysBetween(today, aid.closes!);
    const text = left === 0 ? "Acaba hoy" : left === 1 ? "Acaba mañana" : `Quedan ${left} días`;
    return <span className={cn("font-semibold", left <= 7 ? "text-danger" : "text-success")}>{text}</span>;
  }
  if (phase === "soon") return <span className="font-medium text-ink">Abre el {short(aid.opens!, today)}</span>;
  if (phase === "always") return <span className="text-muted">{aid.note || "Cuando quieras"}</span>;
  if (aid.opens && untilNext(aid, today) < 0) return <span className="font-medium text-ink">Suele abrir por estas fechas</span>;
  if (aid.opens) return <span className="text-muted">Suele abrir en {MONTHS[Number(aid.opens.slice(5, 7)) - 1]}</span>;
  if (aid.closes) return <span className="text-muted">Cerró el {short(aid.closes, today)}</span>;
  return <span className="text-muted">{aid.note || "Sin fecha aún"}</span>;
}

/** El plazo entero, en una frase, para la ficha abierta. */
function periodText(aid: Aid, today: string) {
  if (aid.always_open) return null;
  const range = aid.opens && aid.closes
    ? `del ${short(aid.opens, today)} al ${short(aid.closes, today)}`
    : aid.closes ? `hasta el ${short(aid.closes, today)}` : null;
  if (!range) return null;
  return aid.closes && aid.closes < today ? `Último plazo: ${range}` : `Plazo: ${range}`;
}

/** Ayudas: becas, abonos, ayudas al alquiler… con su plazo. La lista se
 *  revisa sola cada semana en las webs oficiales (lo hace el servidor). */
export function AidsView() {
  const { data, isLoading } = useAids();
  const actions = useAidActions();
  const today = isoDate(useToday());
  const [filter, setFilter] = useState<Filter>("all");
  const [showHidden, setShowHidden] = useState(false);
  const confirmDelete = useConfirmDelete();

  const items = data?.items ?? [];
  const proposals = items.filter((a) => a.review);
  const shown = items.filter((a) => !a.review && inFilter(a, filter));
  const hidden = shown.filter((a) => a.status === "descartada");
  const visible = shown.filter((a) => a.status !== "descartada");

  const askDelete = (aid: Aid) => (from: Element) =>
    confirmDelete.ask(from, {
      title: `¿Eliminar «${aid.name}»?`,
      message: "Dejará de salir en la lista y de revisarse.",
      onConfirm: () => actions.remove.mutate(aid),
    });

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="flex items-center gap-3 text-[34px] font-bold leading-tight tracking-tight text-ink"><AreaIcon view="aids" size="lg" />Ayudas</h1>
      <p className="mb-5 mt-1 text-[15px] text-muted">
        Becas, transporte y vivienda. Se revisan cada semana en sus webs oficiales
        {data?.last_check && <> (la última vez, {lastCheck(data.last_check, today)})</>}.
      </p>

      <Segmented label="Tipo de ayuda" options={FILTERS} value={filter} onChange={setFilter} stretch className="mb-5" />

      {isLoading && (
        <div className="section">
          <SkeletonRows />
        </div>
      )}

      {proposals.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-muted">Nuevas, por revisar</h2>
          <ul className="section divide-y divide-line">
            {proposals.map((aid) => (
              <Proposal key={aid.id} aid={aid} actions={actions} />
            ))}
          </ul>
        </section>
      )}

      {GROUPS.map(({ phase, title }) => {
        const group = sortGroup(phase, visible.filter((a) => phaseOf(a, today) === phase), today);
        if (!group.length) return null;
        return (
          <section key={phase} className="mb-8">
            <h2 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-muted">{title}</h2>
            <ul className="section divide-y divide-line">
              {group.map((aid) => (
                <AidRow key={aid.id} aid={aid} today={today} actions={actions} onDelete={askDelete(aid)} />
              ))}
            </ul>
          </section>
        );
      })}

      {!isLoading && visible.length === 0 && hidden.length === 0 && (
        <p className="section py-6 text-center text-[15px] text-muted">No hay ayudas de este tipo.</p>
      )}

      {hidden.length > 0 && (
        <section className="mb-8">
          <button
            onClick={() => setShowHidden((v) => !v)}
            aria-expanded={showHidden}
            className="mb-2 flex items-center gap-1 px-1 text-[13px] font-semibold uppercase tracking-wide text-muted active:opacity-60"
          >
            <ChevronRight width={14} height={14} className={cn("transition-transform", showHidden && "rotate-90")} />
            No me tocan ({hidden.length})
          </button>
          {showHidden && (
            <ul className="section divide-y divide-line">
              {hidden.map((aid) => (
                <AidRow key={aid.id} aid={aid} today={today} actions={actions} onDelete={askDelete(aid)} />
              ))}
            </ul>
          )}
        </section>
      )}

      <AddAid actions={actions} today={today} category={filter === "all" ? "becas" : filter} />
      {data && <Profile profile={data.profile} actions={actions} />}

      {confirmDelete.dialog}
    </div>
  );
}

function lastCheck(iso: string, today: string) {
  const local = isoDate(new Date(iso));
  const diff = daysBetween(local, today);
  if (diff <= 0) return "hoy";
  if (diff === 1) return "ayer";
  return `el ${short(local, today)}`;
}

type Actions = ReturnType<typeof useAidActions>;

function AidRow({
  aid,
  today,
  actions,
  onDelete,
}: {
  aid: Aid;
  today: string;
  actions: Actions;
  onDelete: (from: Element) => void;
}) {
  const [open, setOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  // En el móvil, deslizar a la izquierda pide borrarla (la ✕ sigue para el ordenador).
  const swipe = useSwipeActions<HTMLDivElement>({ onLeft: onDelete, disabled: open });
  const phase = phaseOf(aid, today);
  const badge = BADGE[aid.status];
  // Un plazo que la revisión ha cambiado en las dos últimas semanas.
  const fresh = !!aid.changed_at && daysBetween(isoDate(new Date(aid.changed_at)), today) <= 14;
  const canNote = !!aid.closes && aid.closes >= today && phase !== "always";
  const noted = aid.task_id !== null;
  const period = periodText(aid, today);

  return (
    <li className="relative isolate overflow-hidden">
      {swipe.touch && <SwipeBackdrop x={swipe.x} remove className="" />}
      <motion.div ref={swipe.ref} style={{ x: swipe.x }} className="group relative bg-surface">
        <button
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex w-full items-center gap-3 px-1 py-3 text-left"
        >
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[15px] font-semibold leading-snug text-ink">
              <span>{aid.name}</span>
              {badge && (
                <span
                  className={cn(
                    "rounded-full px-2 py-px text-[11px] font-semibold",
                    aid.status === "concedida" ? "bg-success-soft text-success" : "bg-accent-soft text-accent",
                  )}
                >
                  {badge}
                </span>
              )}
              {fresh && (
                <span data-task-color="orange" className="rounded-full bg-[var(--tc-soft)] px-2 py-px text-[11px] font-semibold text-[var(--tc)]">
                  Plazo nuevo
                </span>
              )}
            </p>
            <p className="mt-0.5 truncate text-[13px] text-muted">
              {[aid.org, aid.amount].filter(Boolean).join(" · ")}
            </p>
            {/* En el móvil, el plazo va debajo para que el nombre no se corte. */}
            <p className="mt-0.5 text-[13px] sm:hidden">
              <Deadline aid={aid} today={today} />
            </p>
          </div>
          <span className="shrink-0 text-right text-[13px] max-sm:hidden">
            <Deadline aid={aid} today={today} />
          </span>
          <ChevronRight
            width={16}
            height={16}
            className={cn("shrink-0 text-faint transition-transform", open && "rotate-90")}
          />
        </button>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              initial={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
              animate={reduceMotion ? { opacity: 1 } : { height: "auto", opacity: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ type: "spring", bounce: 0, duration: 0.32 }}
              className="overflow-hidden"
            >
              <div className="space-y-2 px-1 pb-4 text-[15px] leading-snug text-ink/90">
                {aid.description && <p>{aid.description}</p>}
                {aid.who && (
                  <p>
                    <span className="font-semibold text-ink">Quién: </span>
                    {aid.who}
                  </p>
                )}
                {period && (
                  <p>
                    <span className="font-semibold text-ink">{period.split(":")[0]}:</span>
                    {period.slice(period.indexOf(":") + 1)}
                    {aid.note && phase !== "always" && <span className="text-muted"> · {aid.note}</span>}
                  </p>
                )}
                {aid.change_note && (
                  <p className="text-[14px] text-muted">Última novedad: {aid.change_note}</p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {aid.url && (
                    <a
                      href={aid.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-9 items-center gap-1 rounded-full bg-accent px-3.5 text-[14px] font-semibold text-white active:opacity-70"
                    >
                      {phase === "open" || phase === "always" ? "Ir a pedirla" : "Ver la web"}
                      <ArrowUpRight width={15} height={15} />
                    </a>
                  )}
                  {canNote && (
                    <button
                      onClick={() => !noted && actions.deadline.mutate(aid.id)}
                      disabled={noted}
                      className={cn(
                        "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium active:opacity-70",
                        noted ? "text-success" : "bg-fill text-ink",
                      )}
                    >
                      {noted ? <CheckIcon width={15} height={15} /> : <CalendarIcon width={15} height={15} />}
                      {noted ? "Plazo apuntado" : "Apuntar el plazo"}
                    </button>
                  )}
                  <button
                    onClick={(e) => onDelete(e.currentTarget)}
                    aria-label={`Eliminar ${aid.name}`}
                    className="ml-auto grid size-9 place-items-center rounded-full text-faint transition hover:text-danger pointer-coarse:hidden"
                  >
                    <XIcon width={16} height={16} />
                  </button>
                </div>

                {aid.status !== "descartada" && (
                  <Segmented
                    label={`Cómo tienes «${aid.name}»`}
                    options={STATUSES}
                    value={aid.status}
                    onChange={(status) => actions.edit.mutate({ id: aid.id, status })}
                    stretch
                    className="mt-2"
                  />
                )}
                <div className="flex gap-4 text-[13px]">
                  {aid.status !== "descartada" && (
                    <button
                      onClick={() => actions.edit.mutate({ id: aid.id, status: "descartada" })}
                      className="text-muted active:opacity-60"
                    >
                      No me toca
                    </button>
                  )}
                  {aid.status && (
                    <button
                      onClick={() => actions.edit.mutate({ id: aid.id, status: "" })}
                      className="text-muted active:opacity-60"
                    >
                      {aid.status === "descartada" ? "Volver a la lista" : "Quitar la marca"}
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </li>
  );
}

/** Una propuesta de la revisión semanal: se añade a la lista o se descarta. */
function Proposal({ aid, actions }: { aid: Aid; actions: Actions }) {
  const source = { boe: "BOE", boja: "BOJA", uma: "Web de la UMA" }[aid.source as "boe" | "boja" | "uma"];
  return (
    <li className="px-1 py-3">
      <p className="text-[15px] font-semibold leading-snug text-ink">{aid.name}</p>
      <p className="mt-0.5 text-[13px] text-muted">{[aid.org, aid.amount, source && `Visto en: ${source}`].filter(Boolean).join(" · ")}</p>
      {aid.description && <p className="mt-1.5 text-[15px] leading-snug text-ink/90">{aid.description}</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button
          onClick={() => actions.edit.mutate({ id: aid.id, review: false, status: "interesa" })}
          className="inline-flex min-h-9 items-center gap-1 rounded-full bg-accent px-3.5 text-[14px] font-semibold text-white active:opacity-70"
        >
          Añadir a la lista
        </button>
        <button
          onClick={() => actions.remove.mutate(aid)}
          className="inline-flex min-h-9 items-center rounded-full bg-fill px-3.5 text-[14px] font-medium text-ink active:opacity-70"
        >
          Descartar
        </button>
        {aid.url && (
          <a
            href={aid.url}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto inline-flex items-center gap-1 text-[14px] font-medium text-accent active:opacity-60"
          >
            Ver convocatoria
            <ArrowUpRight width={14} height={14} />
          </a>
        )}
      </div>
    </li>
  );
}

/** Apuntar a mano una ayuda que no está (la revisión semanal también la vigilará). */
function AddAid({ actions, today, category }: { actions: Actions; today: string; category: AidCategory }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [closes, setCloses] = useState<string | null>(null);
  const ready = name.trim().length > 0;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        actions.add.mutate({ name: name.trim(), url: url.trim(), closes, category });
        setName("");
        setUrl("");
        setCloses(null);
      }}
      className="section mb-6"
    >
      <div className="flex items-center gap-3 px-1">
        <span className="grid size-[22px] shrink-0 place-items-center text-2xl font-light leading-none text-accent">+</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Apuntar otra ayuda"
          aria-label="Nombre de la ayuda"
          enterKeyHint="done"
          className="w-full bg-transparent py-1.5 text-[15px] text-ink outline-none placeholder:text-muted"
        />
        {ready && (
          <button type="submit" className="text-[15px] font-semibold text-accent active:opacity-60">
            Añadir
          </button>
        )}
      </div>
      {/* Con algo escrito: el enlace y el plazo (si salieran al enfocar, la lista saltaría al salir). */}
      {ready && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line px-1 pt-2.5">
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Enlace (opcional)"
            aria-label="Enlace de la ayuda"
            inputMode="url"
            className="min-w-0 flex-1 rounded-md bg-fill/60 px-2.5 py-1.5 text-[15px] text-ink outline-none ring-accent placeholder:text-muted focus:ring-2"
          />
          <DateChip
            label="Hasta"
            prefix="Hasta"
            icon={<CalendarIcon width={15} height={15} />}
            value={closes}
            min={today}
            onChange={setCloses}
            className="bg-fill px-3 py-1.5 text-ink"
          />
        </div>
      )}
    </form>
  );
}

/** Lo que la IA tiene en cuenta para proponer ayudas nuevas. */
function Profile({ profile, actions }: { profile: string; actions: Actions }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(profile);
  return (
    <section className="mb-6 px-1 text-[13px] leading-snug text-muted">
      <p className="mb-1 font-semibold uppercase tracking-wide">Para buscarte ayudas nuevas</p>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) actions.profile.mutate(draft.trim());
            setEditing(false);
          }}
        >
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={4}
            maxLength={1000}
            aria-label="Tu situación"
            autoFocus
            className="w-full rounded-lg bg-fill/60 p-2.5 text-[15px] text-ink outline-none ring-accent focus:ring-2"
          />
          <div className="mt-1.5 flex gap-3">
            <button type="submit" className="text-[15px] font-semibold text-accent active:opacity-60">
              Guardar
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(profile);
                setEditing(false);
              }}
              className="text-[15px] text-muted active:opacity-60"
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <p>
          {profile}{" "}
          <button
            onClick={() => {
              setDraft(profile);
              setEditing(true);
            }}
            className="font-medium text-accent active:opacity-60"
          >
            Cambiar
          </button>
        </p>
      )}
    </section>
  );
}
