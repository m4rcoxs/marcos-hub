import type { Modifier } from "@dnd-kit/core";

/** Equivalente al de @dnd-kit/modifiers, sin añadir otra dependencia. */
export const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 });
