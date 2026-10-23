import { cn } from "../../lib/cn";
import { TASK_COLORS } from "../../lib/taskDays";
import type { TaskColor } from "../../lib/types";

/** Fila de colores para elegir cómo se pinta una entrega en el calendario. */
export function ColorDots({
  value,
  onChange,
  label = "Color en el calendario",
}: {
  value: TaskColor;
  onChange: (c: TaskColor) => void;
  label?: string;
}) {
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
          onClick={() => onChange(c.value)}
          className={cn(
            "size-5 rounded-full bg-[var(--tc-solid)] transition active:scale-90",
            value === c.value && "ring-2 ring-[var(--tc-solid)] ring-offset-2 ring-offset-surface",
          )}
        />
      ))}
    </span>
  );
}
