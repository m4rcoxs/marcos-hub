import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

const POLL_MS = 30_000;
// Lo que puede cambiar desde fuera de la web: el asistente, Telegram (hábitos
// con sus botones), el atajo de pasos del iPhone o iCloud.
const POLLED = ["tasks", "events", "subscriptions", "school", "habits", "notices", "aids"];

/** Mantiene la UI al día con lo que cambian la IA, Telegram o iCloud.
 *
 *  Con un servidor persistente escucha /api/events (SSE) e invalida la caché
 *  al instante. En serverless ese canal no existe (el servidor lo cierra con
 *  un 204): entonces refresca cada 30 s mientras la app está visible.
 *  La web publicada (build de producción) ni lo pregunta: cada pregunta
 *  despertaba una función del servidor al abrir la app, para nada. */
export function useServerEvents() {
  const qc = useQueryClient();

  useEffect(() => {
    let poll: ReturnType<typeof setInterval> | undefined;
    const startPolling = () => {
      // Solo se vuelve a pedir lo que está en pantalla (TanStack ignora el resto).
      poll ??= setInterval(() => {
        if (document.visibilityState !== "visible") return;
        for (const key of POLLED) qc.invalidateQueries({ queryKey: [key] });
      }, POLL_MS);
    };
    if (!import.meta.env.DEV) {
      startPolling();
      return () => clearInterval(poll);
    }

    const source = new EventSource("/api/events");
    let hadError = false;

    source.onmessage = (msg) => {
      try {
        const { type } = JSON.parse(msg.data) as { type: string };
        if (type === "tasks.changed") qc.invalidateQueries({ queryKey: ["tasks"] });
        if (type === "calendar.changed") qc.invalidateQueries({ queryKey: ["events"] });
        if (type === "school.changed") qc.invalidateQueries({ queryKey: ["school"] });
        if (type === "subscriptions.changed") qc.invalidateQueries({ queryKey: ["subscriptions"] });
        if (type === "habits.changed") qc.invalidateQueries({ queryKey: ["habits"] });
        if (type === "projects.changed") qc.invalidateQueries({ queryKey: ["projects"] });
        if (type === "notices.changed") qc.invalidateQueries({ queryKey: ["notices"] });
      } catch {
        /* mensaje no válido: se ignora */
      }
    };
    source.onerror = () => {
      hadError = true;
      // CLOSED = el navegador ha dejado de reintentar: no hay canal en vivo.
      if (source.readyState === EventSource.CLOSED) startPolling();
    };
    source.onopen = () => {
      // Tras una reconexión podemos habernos perdido avisos.
      if (hadError) qc.invalidateQueries();
      hadError = false;
    };

    return () => {
      source.close();
      clearInterval(poll);
    };
  }, [qc]);
}
