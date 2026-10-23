import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { hexToHsv, hsvToHex, parseHex, type Hsv } from "../lib/colors";
import { cn } from "../lib/cn";

/** Colores del sistema de Apple, para elegir de un toque. */
const PRESETS = [
  "#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#00c7be", "#30b0c7",
  "#32ade6", "#007aff", "#5856d6", "#af52de", "#ff2d55", "#a2845e",
  "#8e8e93", "#1c1c1e",
];

/** Selector de color a mano, como el de iOS: colores rápidos, un cuadro
 *  para la saturación y el brillo, la barra del tono y el código (#rrggbb).
 *  Mientras se arrastra solo cambia la vista previa; `onChange` llega al
 *  soltar, para no mandar al servidor un color por cada píxel. */
export function ColorPickerPanel({ value, onChange }: { value: string; onChange: (hex: `#${string}`) => void }) {
  const [hsv, setHsvState] = useState<Hsv>(() => hexToHsv(parseHex(value) ?? "#007aff"));
  // Lo último arrastrado, para enviarlo al soltar sin esperar a que se pinte.
  const latest = useRef(hsv);
  const setHsv = (next: Hsv) => {
    latest.current = next;
    setHsvState(next);
  };
  const hex = hsvToHex(hsv);
  const [draft, setDraft] = useState<string>(hex);
  useEffect(() => setDraft(hex), [hex]);

  const pick = (next: `#${string}`) => {
    setHsv(hexToHsv(next));
    onChange(next);
  };

  return (
    <div className="space-y-3 p-4">
      <div className="grid grid-cols-7 gap-2" role="radiogroup" aria-label="Colores rápidos">
        {PRESETS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={hex === c}
            aria-label={c}
            onClick={() => pick(c as `#${string}`)}
            style={{ background: c }}
            className={cn(
              "aspect-square rounded-full transition active:scale-90",
              hex === c && "ring-2 ring-[var(--color-ink)] ring-offset-2 ring-offset-surface",
            )}
          />
        ))}
      </div>

      {/* Saturación (horizontal) y brillo (vertical) del tono elegido */}
      <Area
        label="Saturación y brillo"
        className="h-36 rounded-xl"
        style={{
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`,
        }}
        x={hsv.s}
        y={1 - hsv.v}
        onMove={(x, y) => setHsv({ ...latest.current, s: x, v: 1 - y })}
        onEnd={() => onChange(hsvToHex(latest.current))}
        thumb={hex}
        onKey={(dx, dy) => {
          const next = { ...hsv, s: clamp(hsv.s + dx), v: clamp(hsv.v - dy) };
          setHsv(next);
          onChange(hsvToHex(next));
        }}
      />
      <Area
        label="Tono"
        className="h-6 rounded-full"
        style={{
          background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)",
        }}
        x={hsv.h / 360}
        y={0.5}
        onMove={(x) => setHsv({ ...latest.current, h: x * 360 })}
        onEnd={() => onChange(hsvToHex(latest.current))}
        thumb={`hsl(${hsv.h} 100% 50%)`}
        onKey={(dx) => {
          const next = { ...hsv, h: (hsv.h + dx * 360 + 360) % 360 };
          setHsv(next);
          onChange(hsvToHex(next));
        }}
      />

      <div className="flex items-center gap-2.5">
        <span className="size-8 shrink-0 rounded-full border border-line" style={{ background: hex }} />
        <input
          value={draft}
          aria-label="Código del color"
          spellCheck={false}
          autoCapitalize="none"
          maxLength={7}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            const parsed = parseHex(draft);
            if (parsed && parsed !== hex) pick(parsed);
            else setDraft(hex);
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="min-w-0 flex-1 rounded-lg bg-fill/60 px-3 py-1.5 font-mono text-[15px] uppercase text-ink outline-none ring-accent focus:ring-2"
        />
      </div>
    </div>
  );
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Zona que se arrastra (el cuadro o la barra), con su bolita. Teclado:
 *  flechas para moverla. */
function Area({
  label,
  className,
  style,
  x,
  y,
  thumb,
  onMove,
  onEnd,
  onKey,
}: {
  label: string;
  className: string;
  style: React.CSSProperties;
  x: number;
  y: number;
  thumb: string;
  onMove: (x: number, y: number) => void;
  onEnd: () => void;
  onKey: (dx: number, dy: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const at = (e: ReactPointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    onMove(clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height));
  };

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuenow={Math.round(x * 100)}
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        at(e);
      }}
      onPointerMove={(e) => dragging.current && at(e)}
      onPointerUp={() => {
        dragging.current = false;
        onEnd();
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.02;
        const moves: Record<string, [number, number]> = {
          ArrowLeft: [-step, 0],
          ArrowRight: [step, 0],
          ArrowUp: [0, -step],
          ArrowDown: [0, step],
        };
        if (!moves[e.key]) return;
        e.preventDefault();
        onKey(...moves[e.key]);
      }}
      style={style}
      className={cn("relative cursor-crosshair touch-none outline-none ring-accent ring-offset-2 ring-offset-surface focus-visible:ring-2", className)}
    >
      <span
        className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_1px_6px_rgb(0_0_0/0.35)]"
        style={{ left: `${x * 100}%`, top: `${y * 100}%`, background: thumb }}
      />
    </div>
  );
}
