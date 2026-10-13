import { useState } from "react";
import { cn } from "../../lib/cn";
import { CalendarIcon } from "../icons";
import { DateChip } from "./DateChip";

export interface NewTask {
  title: string;
  planned_date: string | null;
}

/** Alta rápida de una tarea: el texto y, si quieres, el día en que la harás.
 *  (Las entregas se crean desde el calendario.) */
export function AddTask({ onAdd }: { onAdd: (task: NewTask) => void }) {
  const [value, setValue] = useState("");
  const [planned, setPlanned] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  // El día aparece al empezar a escribir, para no ocupar sitio antes.
  const showDate = focused || !!value || !!planned;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const title = value.trim();
        if (!title) return;
        onAdd({ title, planned_date: planned });
        setValue("");
        setPlanned(null);
      }}
      // El foco se mira en todo el formulario: pasar del texto a la fecha no
      // debe ocultarla.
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

      {showDate && (
        <div className="flex items-center gap-2 pb-2 pl-[34px]">
          <DateChip
            label="Día"
            icon={<CalendarIcon width={14} height={14} />}
            value={planned}
            onChange={setPlanned}
            className={cn("bg-fill px-2.5 py-1", planned ? "font-medium text-ink" : "text-muted")}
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
