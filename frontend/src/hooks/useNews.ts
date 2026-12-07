import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api";
import { showToast } from "../stores/toastStore";

/** Cambia una vez al día: con mirarlo al volver a la app basta. */
export const useNews = () => useQuery({ queryKey: ["news"], queryFn: api.news, staleTime: 5 * 60_000 });

/** El botón de actualizar de Noticias. Sus fallos los explica él: no es un
 *  cambio que "no se ha guardado". */
export function useRefreshNews() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.refreshNews,
    meta: { ownErrors: true },
    onSuccess: (digest) => qc.setQueryData(["news"], digest),
    onError: (error) => {
      // 429 (no quedan) y 503 (ningún periódico responde) traen su frase.
      if (error instanceof ApiError && [429, 503].includes(error.status)) showToast(error.message);
      else if (error instanceof ApiError) showToast("No se han podido actualizar las noticias. Prueba en un rato.");
      else showToast("Sin conexión: no se han podido actualizar las noticias");
      // El contador puede haber cambiado (p. ej. se acabó el cupo).
      qc.invalidateQueries({ queryKey: ["news"] });
    },
  });
}
