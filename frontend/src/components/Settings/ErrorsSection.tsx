import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useState } from "react";
import { api } from "../../lib/api";
import { cn } from "../../lib/cn";
import { addDays, fmtShortDate, fmtTime, sameDay } from "../../lib/dates";
import type { ErrorEntry } from "../../lib/types";
import { showToast } from "../../stores/toastStore";
import { CheckIcon, CopyIcon } from "../icons";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";

/** "hoy, 08:30", "ayer, 21:10" o "3 dic, 10:05". */
function when(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const day = sameDay(d, today) ? "hoy" : sameDay(d, addDays(today, -1)) ? "ayer" : fmtShortDate(d);
  return `${day}, ${fmtTime(d)}`;
}

/** Texto para pegárselo a quien lo vaya a arreglar. */
function asText(e: ErrorEntry) {
  const times = e.count > 1 ? ` (${e.count} veces desde ${when(e.first_seen)})` : "";
  return [`[${e.area} · ${e.level}] ${when(e.last_seen)}${times}`, e.message, e.detail].filter(Boolean).join("\n");
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${what} copiado`);
  } catch {
    showToast("No se ha podido copiar");
  }
}

/** Ajustes → Errores: lo que ha fallado en el servidor, en los servicios de
 *  fuera (periódicos, IA, iCloud, Telegram) y en la web de cada dispositivo.
 *  Se marcan como resueltos con el ✓ (o deslizando a la derecha) y, si
 *  vuelven a pasar, reaparecen. */
export function ErrorsSection() {
  const qc = useQueryClient();
  const { data: errors, isLoading } = useQuery({ queryKey: ["errors"], queryFn: api.errors });
  const reopen = useMutation({
    mutationFn: api.reopenError,
    onSuccess: (list) => qc.setQueryData(["errors"], list),
  });
  const resolve = useMutation({
    mutationFn: api.resolveError,
    onMutate: (id) => {
      const before = qc.getQueryData<ErrorEntry[]>(["errors"]);
      qc.setQueryData<ErrorEntry[]>(["errors"], (list) => list?.filter((e) => e.id !== id));
      return { before };
    },
    onError: (_error, _id, context) => qc.setQueryData(["errors"], context?.before),
    onSuccess: (list, id) => {
      qc.setQueryData(["errors"], list);
      showToast("Marcado como resuelto", () => reopen.mutate(id));
    },
  });
  const list = errors ?? [];

  return (
    <>
      <div className="mb-2 mt-7 flex items-end justify-between gap-4 px-4">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">Errores</h2>
        {list.length > 1 && (
          <button
            onClick={() => copy(list.map(asText).join("\n\n"), "Todo")}
            className="text-[15px] text-accent active:opacity-60"
          >
            Copiar todo
          </button>
        )}
      </div>
      {/* overflow-hidden + isolate: las filas (que se deslizan) respetan las esquinas redondeadas. */}
      <div className="card isolate overflow-hidden !p-0">
        {!isLoading && list.length === 0 && (
          <p className="px-4 py-4 text-[15px] text-muted">No hay errores. Si algo falla, aparecerá aquí.</p>
        )}
        <ul className="divide-y divide-line">
          {list.map((e) => (
            <ErrorRow key={e.id} error={e} onResolve={() => resolve.mutate(e.id)} />
          ))}
        </ul>
      </div>
      <p className="mt-2 px-4 text-[13px] text-muted">
        Fallos del servidor, de lo que viene de fuera (periódicos, IA, iCloud, Telegram) y de la web en tus
        dispositivos. Cópialos para arreglarlos; se borran solos al mes.
      </p>
    </>
  );
}

function ErrorRow({ error: e, onResolve }: { error: ErrorEntry; onResolve: () => void }) {
  const [open, setOpen] = useState(false);
  const swipe = useSwipeActions<HTMLDivElement>({ onRight: onResolve });
  return (
    <li className="relative isolate overflow-hidden">
      {swipe.touch && <SwipeBackdrop x={swipe.x} complete className="" />}
      <motion.div ref={swipe.ref} style={{ x: swipe.x }} className="relative bg-surface py-3 pl-4 pr-2">
        <div className="flex items-start gap-1">
          {/* Tocar el texto enseña (o esconde) el detalle técnico. */}
          <button
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className="min-w-0 flex-1 text-left active:opacity-60"
          >
            <span className="flex items-center gap-2">
              <span
                aria-label={e.level === "error" ? "Error" : "Aviso"}
                className={cn("size-2 shrink-0 rounded-full", e.level === "error" ? "bg-danger" : "bg-[#ff9500]")}
              />
              <span className="truncate text-[15px] font-semibold text-ink">{e.area}</span>
            </span>
            <span className="mt-0.5 block text-[12px] tabular-nums text-muted">
              {when(e.last_seen)}
              {e.count > 1 && ` · ${e.count} veces desde ${when(e.first_seen)}`}
            </span>
            <span className={cn("mt-1 block break-words text-[15px] leading-snug text-ink/90", !open && "line-clamp-3")}>
              {e.message}
            </span>
          </button>
          <button
            onClick={() => copy(asText(e), "Error")}
            aria-label="Copiar error"
            title="Copiar"
            className="-mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-muted transition-colors active:bg-fill pointer-fine:hover:bg-fill pointer-fine:hover:text-accent"
          >
            <CopyIcon width={17} height={17} />
          </button>
          <button
            onClick={onResolve}
            aria-label="Marcar como resuelto"
            title="Resuelto"
            className="-mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-muted transition-colors active:bg-fill pointer-fine:hover:bg-fill pointer-fine:hover:text-accent"
          >
            <CheckIcon width={18} height={18} strokeWidth={2.4} />
          </button>
        </div>
        {open && e.detail && (
          <pre className="mr-2 mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-fill p-2.5 font-mono text-[11px] leading-relaxed text-muted">
            {e.detail}
          </pre>
        )}
      </motion.div>
    </li>
  );
}
