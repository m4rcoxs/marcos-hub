import { useState } from "react";
import { cn } from "../../lib/cn";

/** La foto del medio. Si no carga (enlace caducado, el medio la bloquea),
 *  no queda un hueco: la fila se queda solo con texto. */
export function NewsPhoto({ src, className }: { src?: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      // Sin decir desde dónde se pide: algunos medios no dejan enseñar sus
      // fotos en otras webs, y así tampoco saben qué se lee.
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn("shrink-0 bg-fill object-cover", className)}
    />
  );
}
