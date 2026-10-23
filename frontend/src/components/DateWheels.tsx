import { useEffect, useLayoutEffect, useRef } from "react";
import { cn } from "../lib/cn";

const ITEM = 36; // alto de cada fila, en px
const VISIBLE = 5; // filas a la vista (la del centro es la elegida)

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const daysIn = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

/** Ruedas para elegir fecha, como las del iPhone: día, mes y año (o solo
 *  mes y año con `withDay={false}`). Cada rueda se gira con el dedo, con la
 *  rueda del ratón, pulsando una fila o con las flechas del teclado. */
export function DateWheels({
  value,
  onChange,
  withDay = true,
  years = 30,
}: {
  value: Date;
  onChange: (date: Date) => void;
  withDay?: boolean;
  /** Años a cada lado del actual. */
  years?: number;
}) {
  const thisYear = new Date().getFullYear();
  const yearList = Array.from({ length: years * 2 + 1 }, (_, i) => thisYear - years + i);
  const y = value.getFullYear();
  const m = value.getMonth();
  const d = value.getDate();
  const dayList = Array.from({ length: daysIn(y, m) }, (_, i) => i + 1);

  // Al cambiar de mes o año el día se ajusta si no existe (31 → 30).
  const set = (year: number, month: number, day: number) =>
    onChange(new Date(year, month, Math.min(day, daysIn(year, month)), value.getHours(), value.getMinutes()));

  return (
    <div className="relative flex justify-center gap-1 px-3 py-2">
      {/* La franja de la fila elegida, a lo ancho de todas las ruedas */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-3 top-1/2 -translate-y-1/2 rounded-lg bg-fill"
        style={{ height: ITEM }}
      />
      {withDay && (
        <Wheel label="Día" items={dayList.map(String)} index={d - 1} onChange={(i) => set(y, m, i + 1)} className="w-14" />
      )}
      <Wheel label="Mes" items={MONTHS.map(cap)} index={m} onChange={(i) => set(y, i, d)} className="w-36" />
      <Wheel
        label="Año"
        items={yearList.map(String)}
        index={Math.max(0, yearList.indexOf(y))}
        onChange={(i) => set(yearList[i], m, d)}
        className="w-20"
      />
    </div>
  );
}

function Wheel({
  label,
  items,
  index,
  onChange,
  className,
}: {
  label: string;
  items: string[];
  index: number;
  onChange: (index: number) => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Si la fila elegida cambia desde fuera (otra rueda, "Hoy"), la rueda va a ella.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && Math.round(el.scrollTop / ITEM) !== index) el.scrollTop = index * ITEM;
  }, [index, items.length]);
  useEffect(() => () => clearTimeout(settle.current), []);

  const go = (i: number, smooth = true) => {
    const next = Math.max(0, Math.min(items.length - 1, i));
    ref.current?.scrollTo({ top: next * ITEM, behavior: smooth ? "smooth" : "auto" });
  };

  return (
    <div
      ref={ref}
      role="listbox"
      tabIndex={0}
      aria-label={label}
      aria-activedescendant={`${label}-${index}`}
      // Cuando la rueda se para, la fila del centro es la elegida.
      onScroll={(e) => {
        const el = e.currentTarget;
        clearTimeout(settle.current);
        settle.current = setTimeout(() => {
          const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM)));
          if (i !== index) onChange(i);
        }, 90);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        go(index + (e.key === "ArrowDown" ? 1 : -1));
      }}
      style={{
        height: ITEM * VISIBLE,
        paddingBlock: ITEM * Math.floor(VISIBLE / 2),
        maskImage: "linear-gradient(to bottom, transparent, #000 35%, #000 65%, transparent)",
      }}
      className={cn(
        "no-scrollbar relative snap-y snap-mandatory overflow-y-scroll overscroll-contain rounded-lg outline-none ring-accent focus-visible:ring-2",
        className,
      )}
    >
      {items.map((item, i) => (
        <div
          key={item}
          id={`${label}-${i}`}
          role="option"
          aria-selected={i === index}
          onClick={() => go(i)}
          style={{ height: ITEM }}
          className={cn(
            "grid cursor-pointer snap-center place-items-center text-[20px] tabular-nums transition-colors",
            i === index ? "text-ink" : "text-muted",
          )}
        >
          {item}
        </div>
      ))}
    </div>
  );
}
