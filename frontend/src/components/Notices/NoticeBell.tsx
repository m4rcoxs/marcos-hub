import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHabitActions, useHabits } from "../../hooks/useHabits";
import { useToday } from "../../hooks/useToday";
import { api } from "../../lib/api";
import { cn } from "../../lib/cn";
import { addDays, fmtShortDate, fmtTime, isoDate, sameDay, startOfWeek } from "../../lib/dates";
import type { Notice, Notices } from "../../lib/types";
import { showToast } from "../../stores/toastStore";
import { anchorOf, type Anchor } from "../../stores/uiStore";
import { BellIcon, CheckIcon } from "../icons";
import { Popover } from "../Popover";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";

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

/** Quitar un aviso (su ✓ o deslizarlo a la izquierda) se ve al instante y
 *  se puede deshacer unos segundos. Se quedan hasta que se quitan. */
function useRemoveNotice() {
  const qc = useQueryClient();
  const restore = useMutation({
    mutationFn: api.restoreNotice,
    onSuccess: (notices) => qc.setQueryData(KEY, notices),
  });
  const remove = useMutation({
    mutationFn: (notice: Notice) => api.removeNotice(notice.id),
    onMutate: (notice) =>
      qc.setQueryData<Notices>(KEY, (old) => old && { ...old, items: old.items.filter((n) => n.id !== notice.id) }),
    onSuccess: (notices, notice) => {
      qc.setQueryData(KEY, notices);
      showToast("Aviso quitado", () => restore.mutate(notice));
    },
    onError: () => qc.invalidateQueries({ queryKey: KEY }),
  });
  return (notice: Notice) => remove.mutate(notice);
}

function NoticePanel({ notices, fresh }: { notices: Notice[]; fresh: Set<number> }) {
  const remove = useRemoveNotice();
  return (
    <div className="flex max-h-[min(78dvh,640px)] flex-col bg-surface">
      <p className="border-b border-line/80 px-4 pb-2.5 pt-3 text-[17px] font-semibold text-ink">Avisos</p>
      {notices.length === 0 ? (
        <p className="px-4 py-8 text-center text-[15px] text-muted">
          No hay avisos. Cada mañana te llegará aquí el plan del día.
        </p>
      ) : (
        <ul className="divide-y divide-line/80 overflow-y-auto overscroll-contain">
          {notices.map((notice) => (
            <NoticeItem
              key={notice.id}
              notice={notice}
              unread={fresh.has(notice.id)}
              onRemove={() => remove(notice)}
            />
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

function NoticeItem({ notice, unread, onRemove }: { notice: Notice; unread: boolean; onRemove: () => void }) {
  const today = useToday();
  const swipe = useSwipeActions<HTMLDivElement>({ onLeft: onRemove });
  return (
    <li className="relative isolate overflow-hidden">
      {swipe.touch && <SwipeBackdrop x={swipe.x} remove className="" />}
      <motion.div ref={swipe.ref} style={{ x: swipe.x }} className="relative bg-surface py-3 pl-4 pr-2">
        {unread && <span aria-label="Nuevo" className="absolute left-1.5 top-[18px] size-2 rounded-full bg-accent" />}
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-ink">{notice.title}</p>
            <p className="text-[12px] tabular-nums text-muted">{when(notice.created_at, today)}</p>
          </div>
          <button
            onClick={onRemove}
            aria-label="Quitar aviso"
            title="Quitar"
            className="-mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-muted transition-colors active:bg-fill pointer-fine:hover:bg-fill pointer-fine:hover:text-accent"
          >
            <CheckIcon width={18} height={18} strokeWidth={2.4} />
          </button>
        </div>
        <p className="mt-1 pr-2 whitespace-pre-line text-[15px] leading-snug text-ink/90">{notice.body}</p>
        {notice.kind === "morning" && notice.day === isoDate(today) && <MorningHabits />}
      </motion.div>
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
