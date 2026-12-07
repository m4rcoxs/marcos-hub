import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { applyCachedAccent } from "./hooks/usePreferences";
import "./index.css";
import { registerServiceWorker } from "./lib/push";
import { queryClient } from "./lib/queryClient";

// El color de la app elegido en Ajustes, antes del primer pintado.
applyCachedAccent();

// Tras publicar una versión nueva, una pestaña abierta (o la app del iPhone)
// aún pide los archivos de la anterior, que ya no existen: se recarga sola
// para traer la nueva. Como mucho una vez por minuto, por si el fallo es otro.
window.addEventListener("vite:preloadError", (event) => {
  const RELOADED = "hub-reloaded-at";
  try {
    const last = Number(sessionStorage.getItem(RELOADED) ?? 0);
    if (Date.now() - last < 60_000) return; // el ErrorBoundary ofrece recargar
    sessionStorage.setItem(RELOADED, String(Date.now()));
  } catch {
    /* sin almacenamiento: se recarga igualmente */
  }
  event.preventDefault();
  location.reload();
});

// Recibe los avisos del HUB en el móvil (no guarda nada en caché).
registerServiceWorker();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
