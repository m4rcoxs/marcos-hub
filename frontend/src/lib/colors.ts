import type { CSSProperties } from "react";
import type { TaskColor } from "./types";

/** Un color de los cinco de siempre o, solo en proyectos, uno elegido a mano. */
export type AnyColor = TaskColor | `#${string}`;

export const isCustomColor = (color: string): color is `#${string}` => color.startsWith("#");

/** Atributos para pintar con un color: los cinco de siempre van por
 *  `data-task-color`; uno a mano, por `--custom` (ver index.css). En los dos
 *  casos quedan --tc, --tc-solid y --tc-soft para usarlos igual. */
export const colorAttrs = (color: string): { "data-task-color": string; style?: CSSProperties } =>
  isCustomColor(color)
    ? { "data-task-color": "custom", style: { "--custom": color } as CSSProperties }
    : { "data-task-color": color };

// ── Conversión para el selector ─────────────────────────────────────
export interface Hsv {
  h: number; // 0-360
  s: number; // 0-1
  v: number; // 0-1
}

export const hsvToHex = ({ h, s, v }: Hsv): `#${string}` => {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    const c = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(5)}${f(3)}${f(1)}`;
};

export const hexToHsv = (hex: string): Hsv => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => x / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
};

/** "#abc", "abc123", " #ABC123 " → "#abc123"; lo demás, null. */
export const parseHex = (text: string): `#${string}` | null => {
  let t = text.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(t)) t = [...t].map((c) => c + c).join("");
  return /^[0-9a-f]{6}$/.test(t) ? `#${t}` : null;
};
