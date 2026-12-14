import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { EASE, useAppOpen } from "../lib/motion";

/** Una cifra que cuenta desde cero al aparecer (y desde la anterior cuando
 *  cambia), a la vez que se llenan las barras (E1, la eligió Marcos). */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const open = useAppOpen();
  const reduceMotion = useReducedMotion();
  const [shown, setShown] = useState(reduceMotion ? value : 0);
  const from = useRef(shown);
  useEffect(() => {
    if (!open) return;
    if (reduceMotion) return setShown(value);
    const run = animate(from.current, value, {
      duration: 0.6,
      ease: EASE,
      onUpdate: (n) => setShown((from.current = n)),
    });
    return () => run.stop();
  }, [value, open, reduceMotion]);
  return <>{format(shown)}</>;
}
