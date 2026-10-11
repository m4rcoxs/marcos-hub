import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Los cambios llegan por SSE; no hace falta refetch agresivo.
      staleTime: 60_000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  },
});
