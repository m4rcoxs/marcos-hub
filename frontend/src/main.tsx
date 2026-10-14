import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { applyCachedAccent } from "./hooks/usePreferences";
import "./index.css";
import { queryClient } from "./lib/queryClient";

// El color de la app elegido en Ajustes, antes del primer pintado.
applyCachedAccent();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
