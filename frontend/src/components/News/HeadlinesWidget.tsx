import { useNews } from "../../hooks/useNews";
import { isoDate } from "../../lib/dates";
import { useUI } from "../../stores/uiStore";
import { ChevronRight } from "../icons";
import { SkeletonRows } from "../Splash";

const SHOWN = 3;

/** Las noticias vienen ordenadas por tema: para no enseñar tres de España,
 *  primero una de cada tema (en su orden) y, si faltan, las siguientes. */
const varied = <T extends { category: string }>(items: T[], count: number) => {
  const firstOfEach = items.filter((item, i) => items.findIndex((o) => o.category === item.category) === i);
  const rest = items.filter((item) => !firstOfEach.includes(item));
  const picked = [...firstOfEach, ...rest].slice(0, count);
  return items.filter((item) => picked.includes(item)); // en el orden de siempre
};

/** Los titulares en Inicio, como un widget del iPhone: solo los tres
 *  primeros, sin resumen. Cada uno abre su artículo y "Ver todas" lleva a la
 *  sección Noticias, con los seis y sus resúmenes. */
export function HeadlinesWidget() {
  const { data, isLoading } = useNews();
  const setView = useUI((s) => s.setView);
  const items = varied(data?.items ?? [], SHOWN);
  const today = data?.date === isoDate(new Date());

  // Sin noticias todavía (antes de la primera mañana) no ocupa sitio.
  if (!isLoading && items.length === 0) return null;

  return (
    <section className="section">
      <header className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">
          {today || isLoading ? "Titulares de hoy" : "Últimos titulares"}
        </h2>
        <button
          onClick={() => setView("news")}
          className="-mr-1 flex items-center text-[15px] text-accent active:opacity-60"
        >
          Ver todas
          <ChevronRight width={16} height={16} />
        </button>
      </header>

      {isLoading && <SkeletonRows count={SHOWN} />}
      <ul className="divide-y divide-line">
        {items.map((item) => (
          <li key={item.link}>
            <a
              href={item.link}
              target="_blank"
              rel="noopener noreferrer"
              className="-mx-2 block rounded-xl px-2 py-2.5 transition-colors active:bg-fill pointer-fine:hover:bg-fill/60"
            >
              <p className="text-[12px] font-semibold uppercase tracking-wide text-accent">
                {item.category}
                <span className="font-medium normal-case tracking-normal text-muted"> · {item.source}</span>
              </p>
              <p className="mt-0.5 line-clamp-2 text-[15px] font-medium leading-snug text-ink">{item.title}</p>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
