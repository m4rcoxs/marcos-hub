import { useState } from "react";
import { cn } from "../../lib/cn";
import type { TaskColor } from "../../lib/types";
import { CalendarIcon, FlagIcon } from "../icons";
import { ColorDots } from "./ColorDots";
import { DateChip } from "./DateChip";

export interface NewTask {
  title: string;
  planned_date: string | null;
  due_date: string | null;
  color: TaskColor;
}

export function AddTask({ onAdd }: { onAdd: (task: NewTask) => void }) {
  const [value, setValue] = useState("");
  const [planned, setPlanned] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(null);
  const [color, setColor] = useState<TaskColor>("orange");
  const [focused, setFocused] = useState(false);

  // Las fechas aparecen al empezar a escribir, para no ocupar sitio antes.
  const showDates = focused || !!value || !!planned || !!due;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const title = value.trim();
        if (!title) return;
        onAdd({ title, planned_date: planned, due_date: due, color });
        setValue("");
        setPlanned(null);
        setDue(null);
      }}
      // El foco se mira en todo el formulario: pasar del texto a una fecha
      // no debe ocultar las fechas.
      onFocus={() => setFocused(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
      className="border-b border-line px-1 pb-1"
    >
      <div className="flex items-center gap-3">
        <span className="grid size-[22px] shrink-0 place-items-center text-2xl font-light leading-none text-accent">+</span>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Añadir tarea"
          enterKeyHint="done"
          className="w-full bg-transparent py-2 text-[15px] text-ink outline-none placeholder:text-muted"
        />
      </div>

      {showDates && (
        <div className="space-y-2.5 pb-2 pl-[34px]">
          <div className="flex flex-wrap items-center gap-2">
            <DateChip
              label="Día"
              icon={<CalendarIcon width={14} height={14} />}
              value={planned}
              onChange={setPlanned}
              max={due}
              className={cn("bg-fill px-2.5 py-1", planned ? "font-medium text-ink" : "text-muted")}
            />
            {/* La entrega es lo que se ve en el calendario, con su color */}
            <span data-task-color={color} className="inline-flex">
              <DateChip
                label="Entrega"
                prefix="Entrega"
                icon={<FlagIcon width={14} height={14} />}
                value={due}
                onChange={setDue}
                min={planned}
                className={cn(
                  "px-2.5 py-1",
                  due ? "bg-[var(--tc-soft)] font-medium text-[var(--tc)]" : "bg-fill text-muted",
                )}
              />
            </span>
            {value.trim() && (
              <button type="submit" className="ml-auto text-[15px] font-semibold text-accent active:opacity-60">
                Añadir
              </button>
            )}
          </div>
          {due && (
            <div className="flex items-center gap-3">
              <span className="text-[13px] text-muted">Color en el calendario</span>
              <ColorDots value={color} onChange={setColor} />
            </div>
          )}
        </div>
      )}
    </form>
  );
}
