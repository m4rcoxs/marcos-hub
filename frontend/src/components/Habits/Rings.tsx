import { motion, useReducedMotion } from "motion/react";
import type { Habit } from "../../lib/types";

// Los anillos de Hábitos, también en los widgets de Inicio.
const spring = { type: "spring", bounce: 0, duration: 0.9 } as const;
export const progressOf = (h: Habit) => Math.min(h.days.length / h.goal, 1);
/** 8432 → "8.432" (toLocaleString no separa los miles de 4 cifras en español). */
export const thousands = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

export function Rings({ habits, size, stroke: fixed }: { habits: Habit[]; size: number; stroke?: number }) {
  const reduceMotion = useReducedMotion();
  const R = size / 2;
  const gap = fixed ? 0 : 2.5;
  // Grosor para que quepan todos dejando un hueco en el centro.
  const stroke = fixed ?? Math.max(6, Math.min(18, (R * 0.84) / Math.max(habits.length, 1) - gap));

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0">
      {habits.map((h, i) => {
        const r = R - stroke / 2 - i * (stroke + gap);
        if (r < stroke / 2) return null;
        const progress = progressOf(h);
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
              transition={reduceMotion ? { duration: 0 } : spring}
            />
          </g>
        );
      })}
    </svg>
  );
}

/** Un anillo que se llena hasta `progress` (0-1), con la pista tenue debajo. */
export function ProgressRing({ size, stroke, progress }: { size: number; stroke: number; progress: number }) {
  const reduceMotion = useReducedMotion();
  const R = size / 2;
  const r = R - stroke / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0">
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
          transition={reduceMotion ? { duration: 0 } : spring}
        />
      </g>
    </svg>
  );
}
