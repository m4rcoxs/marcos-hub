import type { ReactNode } from "react";
import { useNews, useRefreshNews } from "../../hooks/useNews";
import { cn } from "../../lib/cn";
import { fmtShortDate, fmtTime, sameDay } from "../../lib/dates";
import type { NewsDigest, NewsItem } from "../../lib/types";
import { showToast } from "../../stores/toastStore";
import { ArrowUpRight, RefreshIcon } from "../icons";
import { SkeletonRows } from "../Splash";

/** Cuándo se preparó el resumen, dicho como lo diría una persona. */
const updatedLabel = (iso: string | null) => {
  if (!iso) return null;
  const at = new Date(iso);
  return sameDay(at, new Date()) ? `Hoy a las ${fmtTime(at)}` : `${fmtShortDate(at)} a las ${fmtTime(at)}`;
};

/** Noticias: las más relevantes de las últimas 24 horas, elegidas cada
 *  mañana a la hora del check-in, y aparte las de Ciberseguridad e IA (una
 *  de cada medio). Cada una abre el artículo en su medio. */
export function NewsView() {
  const { data, isLoading, isError } = useNews();
  const items = data?.items ?? [];
  const field = data?.field ?? [];
  const updated = updatedLabel(data?.generated_at ?? null);
  const refresh = useRefreshNews();

  return (
    <div className="mx-auto max-w-3xl">
      {/* El botón, arriba a la derecha como en iOS sobre el título grande: al
          lado del título lo partía en dos líneas en el móvil. */}
      <div className="flex items-end justify-between gap-3 pt-1">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Noticias</p>
        {data && <RefreshButton digest={data} busy={refresh.isPending} onRefresh={() => refresh.mutate()} />}
      </div>
      <h1 className="text-[34px] font-bold leading-tight tracking-tight text-ink">Lo más importante</h1>
      <p className="mb-6 mt-1 text-[15px] text-muted">
        {refresh.isPending
          ? "Buscando las noticias de ahora…"
          : updated
            ? `${updated} · se renueva cada mañana`
            : "Se renueva cada mañana"}
      </p>

      <Group title="Actualidad">
        {isLoading && <SkeletonRows />}
        {!isLoading && items.length === 0 && (
          <p className="py-6 text-center text-[15px] text-muted">
            {isError
              ? "No se han podido cargar las noticias. Prueba otra vez en un rato."
              : "Las noticias del día llegan cada mañana a las 8:30."}
          </p>
        )}
        <NewsList items={items} />
      </Group>

      {/* Su campo, aparte. Hasta que haya alguna, no ocupa sitio. */}
      {field.length > 0 && (
        <Group title="Ciberseguridad e IA" className="mt-7">
          <NewsList items={field} />
        </Group>
      )}
    </div>
  );
}

/** Actualizar a mano. El número pequeño es cuántas veces quedan sin dejar sin
 *  IA el resumen de mañana (el cupo gratis de Gemini vuelve a las 9:00). Con
 *  0 sigue pudiéndose tocar, pero solo para decir cuándo vuelve a haber. */
function RefreshButton({ digest, busy, onRefresh }: { digest: NewsDigest; busy: boolean; onRefresh: () => void }) {
  const left = digest.refreshes_left;
  const none = left === 0;
  const back = fmtTime(new Date(digest.refreshes_reset_at));
  const label = none
    ? `No quedan actualizaciones hasta las ${back}`
    : left === null
      ? "Actualizar noticias"
      : `Actualizar noticias (quedan ${left})`;
  return (
    <button
      onClick={() => {
        if (busy) return;
        if (none) showToast(`No quedan actualizaciones: vuelve a haber a las ${back}`);
        else onRefresh();
      }}
      aria-label={label}
      title={label}
      aria-disabled={none || busy}
      className={cn(
        "relative grid size-9 shrink-0 place-items-center rounded-full bg-fill active:opacity-60",
        none ? "text-faint" : "text-accent",
      )}
    >
      <RefreshIcon width={19} height={19} className={cn(busy && "animate-spin motion-reduce:animate-pulse")} />
      {left !== null && (
        <span
          aria-hidden
          className={cn(
            "absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[11px] font-semibold tabular-nums leading-none text-white ring-2 ring-bg",
            none ? "bg-faint" : "bg-accent",
          )}
        >
          {left}
        </span>
      )}
    </button>
  );
}

/** Un bloque con su título encima, como las listas agrupadas de Ajustes en iOS. */
function Group({ title, className = "", children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section className={className}>
      <h2 className="mb-2 px-4 text-[13px] font-semibold uppercase tracking-wide text-muted">{title}</h2>
      <div className="card">{children}</div>
    </section>
  );
}

function NewsList({ items }: { items: NewsItem[] }) {
  return (
    <ul className="-my-1 divide-y divide-line">
      {items.map((item) => (
        <NewsRow key={item.link} item={item} />
      ))}
    </ul>
  );
}

function NewsRow({ item }: { item: NewsItem }) {
  return (
    <li>
      <a
        href={item.link}
        target="_blank"
        rel="noopener noreferrer"
        className="group -mx-3 flex gap-3 rounded-2xl px-3 py-3.5 transition-colors active:bg-fill pointer-fine:hover:bg-fill/60"
      >
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-accent">{item.category}</p>
          <h3 className="mt-0.5 text-[17px] font-semibold leading-snug text-ink">{item.title}</h3>
          {item.summary && <p className="mt-1 text-[15px] leading-snug text-muted">{item.summary}</p>}
          <p className="mt-1.5 text-[13px] font-medium text-muted">{item.source}</p>
        </div>
        <ArrowUpRight
          width={18}
          height={18}
          className="mt-0.5 shrink-0 text-faint transition-colors pointer-fine:group-hover:text-accent"
        />
      </a>
    </li>
  );
}
