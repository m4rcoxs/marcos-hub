import { useState } from "react";

export function AddTask({ onAdd }: { onAdd: (title: string) => void }) {
  const [value, setValue] = useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const title = value.trim();
        if (!title) return;
        onAdd(title);
        setValue("");
      }}
      className="flex items-center gap-3 border-b border-line px-1 pb-1"
    >
      <span className="grid size-[22px] shrink-0 place-items-center text-2xl font-light leading-none text-accent">+</span>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Añadir tarea"
        className="w-full bg-transparent py-2 text-[15px] text-ink outline-none placeholder:text-muted"
      />
    </form>
  );
}
