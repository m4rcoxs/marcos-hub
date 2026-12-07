// La pantalla de carga está en index.html (fuera de React) y la quita
// `hideSplash()` de lib/splash.ts.

/** Filas grises que ocupan el sitio de una lista mientras llegan sus datos. */
export function SkeletonRows({ count = 3 }: { count?: number }) {
  return (
    <div className="animate-pulse space-y-3 py-2" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <span className="h-9 w-1 shrink-0 rounded-full bg-fill" />
          <span className="h-3.5 rounded-full bg-fill" style={{ width: `${62 - i * 14}%` }} />
        </div>
      ))}
    </div>
  );
}
