import { motion, useReducedMotion } from "motion/react";
import { useId } from "react";
import { cn } from "../lib/cn";

/** Control segmentado de iOS: la pastilla blanca se desliza hasta la opción
 *  elegida en vez de saltar. Es el único que se usa en el HUB, para que
 *  todos se muevan igual. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  compact,
  stretch,
  className,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  /** Menos aire a los lados, para filas estrechas (p. ej. Mes/Año). */
  compact?: boolean;
  /** A todo lo ancho, con las opciones repartidas a partes iguales. */
  stretch?: boolean;
  className?: string;
}) {
  // Cada control tiene su propia pastilla: si no, se irían de uno a otro.
  const pill = useId();
  const reduceMotion = useReducedMotion();

  return (
    <div
      role="group"
      aria-label={label}
      className={cn("flex rounded-[9px] bg-fill p-0.5 text-[13px] font-medium", className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => !active && onChange(option.value)}
            aria-pressed={active}
            className={cn(
              "relative rounded-[7px] py-1 transition-colors",
              compact ? "px-2.5" : "px-3",
              stretch && "flex-1",
              active ? "text-ink" : "text-muted hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId={pill}
                className="absolute inset-0 rounded-[7px] bg-surface shadow-sm dark:bg-faint"
                transition={reduceMotion ? { duration: 0 } : { type: "spring", bounce: 0, duration: 0.32 }}
              />
            )}
            <span className="relative">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
