import { useQuery } from "@tanstack/react-query";
import { useToday } from "../../hooks/useToday";
import { api } from "../../lib/api";
import { isoDate } from "../../lib/dates";

/** El plan de la mañana (el aviso de hoy) en Escolar, encima de lo próximo:
 *  qué adelantar hoy para las entregas y los exámenes. Sin aviso, no sale. */
export function TodayPlan() {
  const today = useToday();
  const { data } = useQuery({ queryKey: ["notices"], queryFn: api.notices });
  const plan = data?.items.find((n) => n.kind === "morning" && n.day === isoDate(today));
  if (!plan) return null;
  return (
    <section className="section">
      <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted">Tu plan de hoy</h2>
      <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{plan.body}</p>
    </section>
  );
}
