import { motion, useInView, useReducedMotion } from "motion/react";
import { useRef } from "react";
import { EASE, useAppOpen } from "../../lib/motion";
import type { Habit } from "../../lib/types";

// Los anillos de Hábitos, también en los widgets de Inicio. Se llenan cuando
// se ven (no detrás de la pantalla de carga), uno detrás de otro (B2, la
// eligió Marcos).
const STAGGER = 0.09;
const fill = (delay: number) => ({ duration: 0.7, ease: EASE, delay });

/** Si ya se ve en pantalla: hasta entonces, los anillos esperan vacíos. */
function useShown() {
  const ref = useRef<SVGSVGElement>(null);
  const inView = useInView(ref, { once: true });
  return [ref, useAppOpen() && inView] as const;
}
export const progressOf = (h: Habit) => Math.min(h.days.length / h.goal, 1);
/** 8432 → "8.432" (toLocaleString no separa los miles de 4 cifras en español). */
export const thousands = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

export function Rings({ habits, size, stroke: fixed }: { habits: Habit[]; size: number; stroke?: number }) {
  const reduceMotion = useReducedMotion();
  const [ref, shown] = useShown();
  const R = size / 2;
  const gap = fixed ? 0 : 2.5;
  // Grosor para que quepan todos dejando un hueco en el centro.
  const stroke = fixed ?? Math.max(6, Math.min(18, (R * 0.84) / Math.max(habits.length, 1) - gap));

  return (
    <svg ref={ref} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0">
      {habits.map((h, i) => {
        const r = R - stroke / 2 - i * (stroke + gap);
        if (r < stroke / 2) return null;
        const progress = shown || reduceMotion ? progressOf(h) : 0;
        return (
          <g key={h.id} data-task-color={h.color} transform={`rotate(-90 ${R} ${R})`}>
            <circle cx={R} cy={R} r={r} fill="none" stroke="var(--tc-solid)" strokeOpacity={0.2} strokeWidth={stroke} />
            <motion.circle
              cx={R}
              cy={R}
              r={r}
              fill="none"
              stroke="var(--tc-solid)"
              strokeWidth={stroke}
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: progress, opacity: progress > 0 ? 1 : 0 }}
              transition={reduceMotion ? { duration: 0 } : fill(i * STAGGER)}
            />
          </g>
        );
      })}
    </svg>
  );
}

/** Un anillo que se llena hasta `progress` (0-1), con la pista tenue debajo. */
export function ProgressRing({ size, stroke, progress: value, index = 0 }: { size: number; stroke: number; progress: number; index?: number }) {
  const reduceMotion = useReducedMotion();
  const [ref, shown] = useShown();
  const progress = shown || reduceMotion ? value : 0;
  const R = size / 2;
  const r = R - stroke / 2;
  return (
    <svg ref={ref} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0">
      <g transform={`rotate(-90 ${R} ${R})`}>
        <circle cx={R} cy={R} r={r} fill="none" stroke="var(--tc-solid)" strokeOpacity={0.2} strokeWidth={stroke} />
        <motion.circle
          cx={R}
          cy={R}
          r={r}
          fill="none"
          stroke="var(--tc-solid)"
          strokeWidth={stroke}
          strokeLinecap="round"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: progress, opacity: progress > 0 ? 1 : 0 }}
          transition={reduceMotion ? { duration: 0 } : fill(index * STAGGER)}
        />
      </g>
    </svg>
  );
}
