import { useState } from "react";
import { cn } from "../../lib/cn";
import type { TaskColor } from "../../lib/types";
import type { TaskTab } from "../../stores/uiStore";
import { CalendarIcon, FlagIcon } from "../icons";
import { ColorDots } from "./ColorDots";
import { DateChip } from "./DateChip";

export interface NewTask {
  title: string;
  planned_date: string | null;
  due_date: string | null;
  color: TaskColor;
}

/** Formulario de alta. En "Tareas" solo pide el texto (y, si quieres, el día
 *  en que la harás). En "Entregas" la fecha de entrega es obligatoria: es lo
 *  que la convierte en entrega y la pinta en el calendario con su color. */
export function AddTask({ kind, onAdd }: { kind: TaskTab; onAdd: (task: NewTask) => void }) {
  const isEntrega = kind === "entregas";
  const [value, setValue] = useState("");
  const [planned, setPlanned] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(null);
  const [color, setColor] = useState<TaskColor>("orange");
  const [focused, setFocused] = useState(false);

  // Las fechas aparecen al empezar a escribir, para no ocupar sitio antes.
  const showDates = focused || !!value || !!planned || !!due;
  const ready = !!value.trim() && (!isEntrega || !!due);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        onAdd({ title: value.trim(), planned_date: planned, due_date: isEntrega ? due : null, color });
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
          placeholder={isEntrega ? "Añadir entrega" : "Añadir tarea"}
          enterKeyHint="done"
          className="w-full bg-transparent py-2 text-[15px] text-ink outline-none placeholder:text-muted"
        />
      </div>

      {showDates && (
        <div className="space-y-2.5 pb-2 pl-[34px]">
          <div className="flex flex-wrap items-center gap-2">
            {isEntrega && (
              <span data-task-color={color} className="inline-flex">
                <DateChip
                  label="Fecha de entrega"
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
            )}
            <DateChip
              label={isEntrega ? "Día para hacerla" : "Día"}
              icon={<CalendarIcon width={14} height={14} />}
              value={planned}
              onChange={setPlanned}
              max={isEntrega ? due : null}
              className={cn("bg-fill px-2.5 py-1", planned ? "font-medium text-ink" : "text-muted")}
            />
            {value.trim() && (
              <button
                type="submit"
                disabled={!ready}
                className="ml-auto text-[15px] font-semibold text-accent active:opacity-60 disabled:text-faint"
              >
                Añadir
              </button>
            )}
          </div>
          {isEntrega && value.trim() && !due && (
            <p className="text-[13px] text-muted">Elige la fecha de entrega para añadirla.</p>
          )}
          {isEntrega && due && (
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
