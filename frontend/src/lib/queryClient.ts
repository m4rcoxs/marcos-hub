import { MutationCache, QueryClient } from "@tanstack/react-query";
import { showToast } from "../stores/toastStore";
import { ApiError } from "./api";

/** Si un cambio no se guarda, la pantalla vuelve a como estaba: que se note
 *  por qué, en vez de deshacerse en silencio. */
const explain = (error: Error) => {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 401) return; // ya lleva a la pantalla de entrada
  if (error instanceof TypeError || !navigator.onLine) showToast("Sin conexión: no se ha guardado el cambio");
  else if (status >= 500) showToast("El servidor no responde ahora mismo: no se ha guardado el cambio");
  else showToast(`No se ha guardado: ${error.message}`);
};

export const queryClient = new QueryClient({
  // `meta: { ownErrors: true }`: esa mutación explica ella misma sus fallos.
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (!mutation.meta?.ownErrors) explain(error);
    },
  }),
  defaultOptions: {
    queries: {
      // Los cambios llegan por SSE; no hace falta refetch agresivo.
      staleTime: 60_000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  },
});
