import { AnimatePresence } from "motion/react";
import { useState } from "react";
import { cn } from "../../lib/cn";
import { isCustomColor } from "../../lib/colors";
import { TASK_COLORS } from "../../lib/taskDays";
import type { TaskColor } from "../../lib/types";
import { anchorOf, type Anchor } from "../../stores/uiStore";
import { ColorPickerPanel } from "../ColorPicker";
import { Popover } from "../Popover";

/** Fila de colores para elegir cómo se pinta una entrega en el calendario.
 *  Con `custom` (solo en proyectos) añade un círculo arcoíris que abre el
 *  selector para elegir cualquier color. */
export function ColorDots<C extends string = TaskColor>({
  value,
  onChange,
  label = "Color en el calendario",
  custom,
}: {
  value: C;
  onChange: (c: C) => void;
  label?: string;
  custom?: boolean;
}) {
  const [picker, setPicker] = useState<Anchor | null>(null);
  const isCustom = isCustomColor(value);

  return (
    <span role="radiogroup" aria-label={label} className="inline-flex items-center gap-2">
      {TASK_COLORS.map((c) => (
        <button
          key={c.value}
          type="button"
          role="radio"
          aria-checked={value === c.value}
          aria-label={c.label}
          title={c.label}
          data-task-color={c.value}
          onPointerDown={(e) => e.stopPropagation()} // que no empiece un arrastre de la tarea
          onClick={() => onChange(c.value as C)}
          className={cn(
            "size-5 rounded-full bg-[var(--tc-solid)] transition active:scale-90",
            value === c.value && "ring-2 ring-[var(--tc-solid)] ring-offset-2 ring-offset-surface",
          )}
        />
      ))}
      {custom && (
        <>
          <button
            type="button"
            role="radio"
            aria-checked={isCustom}
            aria-label="Otro color"
            title="Otro color"
            onClick={(e) => setPicker(anchorOf(e.currentTarget))}
            style={{ background: "conic-gradient(#ff3b30, #ffcc00, #34c759, #32ade6, #5856d6, #ff2d55, #ff3b30)" }}
            className={cn(
              "grid size-5 place-items-center rounded-full transition active:scale-90",
              isCustom && "ring-2 ring-[var(--color-ink)] ring-offset-2 ring-offset-surface",
            )}
          >
            {/* Elegido a mano: el color en el centro del arcoíris. */}
            {isCustom && <span className="size-2.5 rounded-full border border-white" style={{ background: value }} />}
          </button>
          <AnimatePresence>
            {picker && (
              <Popover portal anchor={picker} onClose={() => setPicker(null)} label="Elegir color" width={296}>
                <ColorPickerPanel value={isCustom ? value : "#007aff"} onChange={(hex) => onChange(hex as C)} />
              </Popover>
            )}
          </AnimatePresence>
        </>
      )}
    </span>
  );
}
