import type { ReactNode } from "react";

/** Vista provisional de un área que todavía no está construida. */
export function ComingSoon({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h1 className="mb-6 text-[34px] font-bold leading-tight tracking-tight text-ink">{title}</h1>
      <div className="card flex flex-col items-center px-6 py-16 text-center">
        <span className="mb-4 grid size-14 place-items-center rounded-2xl bg-accent-soft text-accent">{icon}</span>
        <p className="text-[17px] font-semibold text-ink">Próximamente</p>
        <p className="mt-1 max-w-sm text-[15px] leading-relaxed text-muted">{children}</p>
      </div>
    </section>
  );
}
