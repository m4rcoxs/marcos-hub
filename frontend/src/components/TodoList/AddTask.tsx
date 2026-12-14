import { useIsMutating } from "@tanstack/react-query";
import { useRef, useState, type RefObject } from "react";
import { cn } from "../../lib/cn";
import { CalendarIcon } from "../icons";
import { DateChip } from "./DateChip";

export interface NewTask {
  title: string;
  planned_date: string | null;
}

/** Alta rápida de una tarea: el texto y, si quieres, el día en que la harás.
 *  (Las entregas se crean desde el calendario.) */
export function AddTask({ onAdd, plain }: { onAdd: (task: NewTask) => void; plain?: boolean }) {
  const [value, setValue] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [planned, setPlanned] = useState<string | null>(null);
  const adding = useIsMutating({ mutationKey: ["tasks", "add"] }) > 0;

  // El día aparece al empezar a escribir, para no ocupar sitio antes. No
  // depende del foco: al pulsar otra cosa (la ✕ de una tarea) la fila se
  // quitaba, la lista subía y el clic caía en otro sitio o cerraba el aviso.
  const showDate = !!value || !!planned;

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
      className="border-b border-line px-1 pb-1"
    >
      <div className="flex items-center gap-3">
        <PlusButton input={input} has={!!value.trim()} />
        <input
          ref={input}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          // Mientras la IA lee la fecha ("el lunes a las 23:59") no se queda en blanco.
          placeholder={adding ? "Apuntando…" : "Añadir tarea"}
          enterKeyHint="done"
          className={cn(
            "w-full bg-transparent py-2 text-ink outline-none placeholder:text-muted",
            plain ? "text-[17px]" : "text-[15px]",
          )}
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

/** El "+" de "Añadir…": con algo escrito, lo apunta (en el móvil es más
 *  cómodo que buscar "Intro" en el teclado); vacío, lleva al campo. No
 *  quita el foco del campo, para que el teclado no se cierre. */
export function PlusButton({ input, has, small }: { input: RefObject<HTMLInputElement | null>; has: boolean; small?: boolean }) {
  return (
    <button
      type={has ? "submit" : "button"}
      onPointerDown={(e) => e.preventDefault()}
      onClick={() => !has && input.current?.focus()}
      aria-label={has ? "Añadir" : "Escribir"}
      className={cn(
        "grid shrink-0 place-items-center font-light leading-none text-accent active:opacity-50",
        small ? "size-5 text-xl" : "size-[22px] text-2xl",
      )}
    >
      +
    </button>
  );
}
