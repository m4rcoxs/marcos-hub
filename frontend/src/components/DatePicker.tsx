import { useState } from "react";
import { cn } from "../lib/cn";
import { addMonths, fmtMonth, isoDate, sameDay, startOfMonth } from "../lib/dates";
import { DateWheels } from "./DateWheels";
import { ChevronLeft, ChevronRight } from "./icons";

const LETTERS = ["L", "M", "X", "J", "V", "S", "D"];

const fromIso = (iso: string) => new Date(`${iso}T00:00:00`);

/** Calendario para elegir un día, como el de iOS: el mes en una cuadrícula y,
 *  pulsando su nombre, las ruedas para saltar a otro mes o año. Es el que se
 *  usa en el ordenador; en el iPhone se deja el del sistema. */
export function DatePickerPanel({
  value,
  min,
  max,
  onPick,
  onClear,
}: {
  value: string | null;
  min?: string | null;
  max?: string | null;
  onPick: (iso: string) => void;
  /** Sin él no sale "Borrar" (p. ej. una entrega no puede quedarse sin fecha). */
  onClear?: () => void;
}) {
  const today = new Date();
  const [month, setMonth] = useState(() => startOfMonth(value ? fromIso(value) : today));
  const [wheels, setWheels] = useState(false);

  // Huecos hasta el lunes y luego los días del mes.
  const lead = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const outOfRange = (iso: string) => (!!min && iso < min) || (!!max && iso > max);

  return (
    <div className="p-3">
      <div className="mb-2 flex items-center justify-between pl-1">
        <button
          onClick={() => setWheels((w) => !w)}
          aria-expanded={wheels}
          className={cn(
            "flex min-h-9 items-center gap-1 rounded-lg px-1 text-[17px] font-semibold active:opacity-60",
            wheels ? "text-accent" : "text-ink",
          )}
        >
          {fmtMonth(month)}
          <ChevronRight
            width={16}
            height={16}
            className={cn("text-accent transition-transform duration-200", wheels && "rotate-90")}
          />
        </button>
        {!wheels && (
          <div className="flex text-accent">
            <button
              onClick={() => setMonth(addMonths(month, -1))}
              aria-label="Mes anterior"
              className="grid size-9 place-items-center rounded-full active:bg-fill pointer-fine:hover:bg-fill/70"
            >
              <ChevronLeft />
            </button>
            <button
              onClick={() => setMonth(addMonths(month, 1))}
              aria-label="Mes siguiente"
              className="grid size-9 place-items-center rounded-full active:bg-fill pointer-fine:hover:bg-fill/70"
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </div>

      {wheels ? (
        <DateWheels withDay={false} value={month} onChange={(d) => setMonth(startOfMonth(d))} />
      ) : (
        <div className="grid grid-cols-7 gap-y-0.5 text-center" role="grid" aria-label={fmtMonth(month)}>
          {LETTERS.map((l) => (
            <span key={l} className="pb-1 text-[12px] font-semibold text-muted">
              {l}
            </span>
          ))}
          {cells.map((day, i) => {
            if (day === null) return <span key={`_${i}`} />;
            const date = new Date(month.getFullYear(), month.getMonth(), day);
            const iso = isoDate(date);
            const selected = iso === value;
            const isToday = sameDay(date, today);
            return (
              <button
                key={iso}
                disabled={outOfRange(iso)}
                onClick={() => onPick(iso)}
                aria-pressed={selected}
                aria-label={date.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })}
                className={cn(
                  "mx-auto grid size-9 place-items-center rounded-full text-[17px] tabular-nums transition-colors disabled:text-faint",
                  selected
                    ? "bg-accent font-semibold text-white"
                    : cn(isToday ? "font-semibold text-accent" : "text-ink", "pointer-fine:hover:bg-fill"),
                )}
              >
                {day}
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-2 flex items-center justify-between border-t border-line/80 pt-2 text-[15px]">
        <button
          onClick={() => (wheels ? setWheels(false) : onPick(isoDate(today)))}
          disabled={!wheels && outOfRange(isoDate(today))}
          className="min-h-9 px-1 text-accent active:opacity-60 disabled:text-faint"
        >
          {wheels ? "Listo" : "Hoy"}
        </button>
        {onClear && value && !wheels && (
          <button onClick={onClear} className="min-h-9 px-1 text-danger active:opacity-60">
            Borrar
          </button>
        )}
      </div>
    </div>
  );
}
