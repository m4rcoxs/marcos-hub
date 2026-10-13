/** Pantalla de carga. Usa las mismas clases que la de index.html (definidas
 *  allí, en línea), para que al arrancar React no se note el relevo. */
export function Splash() {
  return (
    <div className="splash" role="status" aria-label="Cargando">
      <img src="/icons/icon-192.png" alt="" />
      <i />
    </div>
  );
}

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
