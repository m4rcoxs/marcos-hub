import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHabitActions, useHabits } from "../../hooks/useHabits";
import { useToday } from "../../hooks/useToday";
import { api } from "../../lib/api";
import { cn } from "../../lib/cn";
import { addDays, fmtShortDate, fmtTime, isoDate, sameDay, startOfWeek } from "../../lib/dates";
import { disablePush, enablePush, pushState, type PushState } from "../../lib/push";
import type { Notice, Notices } from "../../lib/types";
import { anchorOf, type Anchor } from "../../stores/uiStore";
import { BellIcon, CheckIcon } from "../icons";
import { Popover } from "../Popover";

const KEY = ["notices"] as const;

/** La campana de la cabecera: el número de avisos sin leer y, al tocarla, el
 *  panel con todos (el plan de cada mañana, el resumen de los domingos). Los
 *  mismos avisos llegan al móvil como notificación; tocarla abre este panel. */
export function NoticeBell() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: api.notices });
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  // Los que estaban sin leer al abrir: conservan su punto mientras el panel sigue abierto.
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const read = useMutation({
    mutationFn: api.readNotices,
    onSuccess: (notices) => qc.setQueryData(KEY, notices),
  });

  const open = useCallback(() => {
    if (!button.current) return;
    const current = qc.getQueryData<Notices>(KEY);
    setFresh(new Set(current?.items.filter((n) => !n.read).map((n) => n.id)));
    setAnchor(anchorOf(button.current));
    if (!current || current.unread > 0) read.mutate();
  }, [qc, read]);

  // Al tocar una notificación del móvil: la app se abre con ?avisos (o, si ya
  // estaba abierta, el service worker se lo dice) y se abre el panel.
  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.has("avisos")) {
      url.searchParams.delete("avisos");
      history.replaceState(history.state, "", url.pathname + url.search + url.hash);
      qc.invalidateQueries({ queryKey: KEY }).then(open);
    }
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "open-notices") qc.invalidateQueries({ queryKey: KEY }).then(open);
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => navigator.serviceWorker?.removeEventListener("message", onMessage);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const unread = data?.unread ?? 0;
  return (
    <>
      <button
        ref={button}
        onClick={() => (anchor ? setAnchor(null) : open())}
        aria-label={unread ? `Avisos, ${unread} sin leer` : "Avisos"}
        aria-expanded={!!anchor}
        className="relative grid size-10 place-items-center rounded-full text-accent transition hover:bg-fill active:opacity-60"
      >
        <BellIcon width={22} height={22} />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[11px] font-bold tabular-nums text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      <AnimatePresence>
        {anchor && (
          <Popover
            portal
            anchor={anchor}
            onClose={() => setAnchor(null)}
            label="Avisos"
            width={Math.min(400, window.innerWidth - 24)}
          >
            <NoticePanel notices={data?.items ?? []} fresh={fresh} />
          </Popover>
        )}
      </AnimatePresence>
    </>
  );
}

function NoticePanel({ notices, fresh }: { notices: Notice[]; fresh: Set<number> }) {
  return (
    <div className="flex max-h-[min(78dvh,640px)] flex-col">
      <div className="border-b border-line/80 px-4 pb-2.5 pt-3">
        <p className="text-[17px] font-semibold text-ink">Avisos</p>
        <PushSwitch />
      </div>
      {notices.length === 0 ? (
        <p className="px-4 py-8 text-center text-[15px] text-muted">
          Aún no hay avisos. Cada mañana te llegará aquí el plan del día.
        </p>
      ) : (
        <ul className="divide-y divide-line/80 overflow-y-auto overscroll-contain">
          {notices.map((notice) => (
            <NoticeItem key={notice.id} notice={notice} unread={fresh.has(notice.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** "Hoy, 08:30", "Ayer, 21:00" o "30 nov, 08:30". */
function when(iso: string, today: Date) {
  const d = new Date(iso);
  const day = sameDay(d, today) ? "Hoy" : sameDay(d, addDays(today, -1)) ? "Ayer" : fmtShortDate(d);
  return `${day}, ${fmtTime(d)}`;
}

function NoticeItem({ notice, unread }: { notice: Notice; unread: boolean }) {
  const today = useToday();
  return (
    <li className="relative px-4 py-3">
      {unread && <span aria-label="Nuevo" className="absolute left-1.5 top-[18px] size-2 rounded-full bg-accent" />}
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 text-[15px] font-semibold text-ink">{notice.title}</p>
        <span className="shrink-0 text-[12px] tabular-nums text-muted">{when(notice.created_at, today)}</span>
      </div>
      <p className="mt-1 whitespace-pre-line text-[15px] leading-snug text-ink/90">{notice.body}</p>
      {notice.kind === "morning" && notice.day === isoDate(today) && <MorningHabits />}
    </li>
  );
}

/** Bajo el plan de hoy, los hábitos que se marcan por la mañana (el sueño):
 *  lo que en Telegram eran los botones del mensaje. */
function MorningHabits() {
  const today = useToday();
  const week = isoDate(startOfWeek(today));
  const { data } = useHabits(week);
  const { toggleDay } = useHabitActions(week);
  const day = isoDate(today);
  const habits = (data?.habits ?? []).filter((h) => h.ask === "morning");
  if (!habits.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-2">
      {habits.map((h) => {
        const done = h.days.includes(day);
        return (
          <button
            key={h.id}
            data-task-color={h.color}
            onClick={() => toggleDay.mutate({ id: h.id, day, done: !done })}
            aria-pressed={done}
            className={cn(
              "flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium transition-colors active:scale-95",
              done ? "bg-[var(--tc-solid)] text-white" : "bg-fill text-ink pointer-fine:hover:bg-fill/70",
            )}
          >
            {done ? (
              <CheckIcon width={15} height={15} />
            ) : (
              <span className="size-3.5 rounded-full border-2 border-[var(--tc-solid)]" />
            )}
            {h.name}
          </button>
        );
      })}
    </div>
  );
}

const HINTS: Partial<Record<PushState, string>> = {
  install:
    "Para que te lleguen al iPhone, añade el HUB a la pantalla de inicio (Compartir → Añadir a pantalla de inicio) y ábrelo desde ahí.",
  denied: "Los avisos están bloqueados en este dispositivo. En el iPhone: Ajustes → Notificaciones → HUB.",
};

/** Activar o quitar los avisos en ESTE dispositivo (cada uno se activa aparte). */
function PushSwitch() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    pushState().then(setState, () => setState("unsupported"));
  }, []);

  const run = (action: () => Promise<PushState>) => {
    setBusy(true);
    setError(false);
    action()
      .then(setState)
      .catch(() => setError(true))
      .finally(() => setBusy(false));
  };

  if (state === null || state === "unsupported") return null;
  if (HINTS[state]) return <p className="mt-1 text-[13px] leading-snug text-muted">{HINTS[state]}</p>;
  return (
    <div className="mt-1 flex items-center justify-between gap-3">
      <span className="text-[13px] text-muted">
        {error
          ? "No se han podido activar. Prueba otra vez."
          : state === "on"
            ? "Te llegan a este dispositivo."
            : "Recíbelos también como notificación."}
      </span>
      <button
        disabled={busy}
        onClick={() => run(state === "on" ? disablePush : enablePush)}
        className={cn(
          "shrink-0 rounded-full px-3 py-1 text-[14px] font-semibold transition active:opacity-60 disabled:opacity-50",
          state === "on" ? "text-muted pointer-fine:hover:bg-fill" : "bg-accent text-white",
        )}
      >
        {state === "on" ? "Desactivar" : "Activar"}
      </button>
    </div>
  );
}
