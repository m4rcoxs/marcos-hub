import { AnimatePresence } from "motion/react";
import { useState, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { fmtDay } from "../../lib/dates";
import { anchorOf, type Anchor } from "../../stores/uiStore";
import { DatePickerPanel } from "../DatePicker";
import { Popover } from "../Popover";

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
  /** No se puede quedar sin fecha (sin "Borrar"), p. ej. una entrega. */
  required?: boolean;
  className?: string;
}

// En el iPhone y el iPad, el selector del sistema (el que le gusta a Marcos);
// en el resto, el nuestro: el de Windows no pega con el HUB.
const nativePicker =
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

/** Botón con la fecha que abre un calendario para elegirla. */
export function DateChip({ label, icon, value, onChange, min, max, prefix, compact, required, className }: Props) {
  const [open, setOpen] = useState<Anchor | null>(null);
  const chip = cn(
    "relative inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full text-[13px] tabular-nums transition active:opacity-60",
    className,
  );
  const content = (
    <>
      {icon}
      {value ? (
        <span>{prefix ? `${prefix} ${fmtDay(value).toLowerCase()}` : fmtDay(value)}</span>
      ) : (
        !compact && <span>{label}</span>
      )}
    </>
  );

  if (nativePicker) {
    // El <input type="date"> real va encima, invisible, para que el toque lo abra sin trucos.
    return (
      <label onPointerDown={(e) => e.stopPropagation()} className={chip}>
        {content}
        <input
          type="date"
          aria-label={label}
          value={value ?? ""}
          min={min ?? undefined}
          max={max ?? undefined}
          required={required}
          onChange={(e) => (e.target.value || !required) && onChange(e.target.value || null)}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
        />
      </label>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-label={value ? `${label}: ${fmtDay(value)}` : label}
        aria-haspopup="dialog"
        onPointerDown={(e) => e.stopPropagation()} // que no empiece un arrastre de la tarea
        onClick={(e) => {
          e.stopPropagation();
          setOpen(anchorOf(e.currentTarget));
        }}
        className={chip}
      >
        {content}
      </button>
      <AnimatePresence>
        {open && (
          <Popover portal anchor={open} onClose={() => setOpen(null)} label={label} width={300}>
            <DatePickerPanel
              value={value}
              min={min}
              max={max}
              onPick={(iso) => {
                if (iso !== value) onChange(iso);
                setOpen(null);
              }}
              onClear={
                required
                  ? undefined
                  : () => {
                      onChange(null);
                      setOpen(null);
                    }
              }
            />
          </Popover>
        )}
      </AnimatePresence>
    </>
  );
}
