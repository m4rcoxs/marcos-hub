import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { fmtDay } from "../../lib/dates";

interface Props {
  /** Qué fecha es ("Día", "Entrega"); se lee en voz alta y sale si aún no hay fecha. */
  label: string;
  icon: ReactNode;
  value: string | null;
  onChange: (value: string | null) => void;
  min?: string | null;
  max?: string | null;
  /** Prefijo delante de la fecha ya elegida, p. ej. "Entrega". */
  prefix?: string;
  /** Sin fecha, muestra solo el icono (para filas con poco sitio). */
  compact?: boolean;
  className?: string;
}

/** Botón que abre el selector de fecha nativo del dispositivo (la rueda de
 *  iOS, el calendario de Windows). El <input type="date"> real está encima,
 *  invisible, para que el toque lo abra sin trucos. */
export function DateChip({ label, icon, value, onChange, min, max, prefix, compact, className }: Props) {
  return (
    <label
      onPointerDown={(e) => e.stopPropagation()} // que no empiece un arrastre de la tarea
      className={cn(
        "relative inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full text-[13px] tabular-nums transition active:opacity-60",
        className,
      )}
    >
      {icon}
      {value ? (
        <span>
          {prefix ? `${prefix} ${fmtDay(value).toLowerCase()}` : fmtDay(value)}
        </span>
      ) : (
        !compact && <span>{label}</span>
      )}
      <input
        type="date"
        aria-label={label}
        value={value ?? ""}
        min={min ?? undefined}
        max={max ?? undefined}
        onChange={(e) => onChange(e.target.value || null)}
        onClick={(e) => {
          // En escritorio, pulsar el campo no abre el calendario por sí solo.
          try {
            e.currentTarget.showPicker?.();
          } catch {
            /* el navegador ya lo abre a su manera */
          }
        }}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  );
}
