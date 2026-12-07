import { ApiError } from "./api";

/** Manda al servidor un fallo de la web en este dispositivo, para verlo
 *  luego en Ajustes → Errores. Nunca molesta: si no se puede mandar, nada.
 *  Como mucho unos pocos por visita y sin repetir el mismo. */
const MAX_PER_PAGE = 5;
const sent = new Set<string>();

export function reportError(error: unknown, extra = "") {
  // Los del servidor ya se guardan allí; los de archivos de una versión
  // anterior tras publicar otra los arregla la recarga de main.tsx.
  if (error instanceof ApiError) return;
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? "Error desconocido");
  if (/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(message)) return;
  if (sent.has(message) || sent.size >= MAX_PER_PAGE) return;
  sent.add(message);
  const stack = error instanceof Error && error.stack ? error.stack : "";
  void fetch("/api/errors/report", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
    body: JSON.stringify({
      message: message.slice(0, 2000),
      detail: [stack, extra].filter(Boolean).join("\n").slice(0, 20000),
      path: location.pathname + location.search,
      touch: navigator.maxTouchPoints > 1,
      standalone:
        matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
    }),
  }).catch(() => {});
}
