import { useState } from "react";
import { cn } from "../../lib/cn";
import { CalendarIcon, FlagIcon } from "../icons";
import { DateChip } from "./DateChip";

export interface NewTask {
  title: string;
  planned_date: string | null;
  due_date: string | null;
}

export function AddTask({ onAdd }: { onAdd: (task: NewTask) => void }) {
  const [value, setValue] = useState("");
  const [planned, setPlanned] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  // Las fechas aparecen al empezar a escribir, para no ocupar sitio antes.
  const showDates = focused || !!value || !!planned || !!due;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const title = value.trim();
        if (!title) return;
        onAdd({ title, planned_date: planned, due_date: due });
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
        <div className="flex flex-wrap items-center gap-2 pb-2 pl-[34px]">
          <DateChip
            label="Día"
            icon={<CalendarIcon width={14} height={14} />}
            value={planned}
            onChange={setPlanned}
            max={due}
            className={cn("px-2.5 py-1", planned ? "bg-task-soft font-medium text-task" : "bg-fill text-muted")}
          />
          <DateChip
            label="Entrega"
            prefix="Entrega"
            icon={<FlagIcon width={14} height={14} />}
            value={due}
            onChange={setDue}
            min={planned}
            className={cn("px-2.5 py-1", due ? "bg-task-soft font-medium text-task" : "bg-fill text-muted")}
          />
          {value.trim() && (
            <button type="submit" className="ml-auto text-[15px] font-semibold text-accent active:opacity-60">
              Añadir
            </button>
          )}
        </div>
      )}
    </form>
  );
}
