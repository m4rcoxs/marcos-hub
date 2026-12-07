import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../lib/api";
import type { Accent, Preferences } from "../lib/types";

const KEY = ["preferences"] as const;
const CACHE = "hub-preferences";

/** Copia en el dispositivo: así el color y el menú salen bien desde el
 *  primer instante, sin esperar al servidor (que puede tardar en despertar). */
const readCache = (): Preferences | undefined => {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE) ?? "null");
    return saved && typeof saved.accent === "string" ? saved : undefined;
  } catch {
    return undefined;
  }
};
const writeCache = (prefs: Preferences) => {
  try {
    localStorage.setItem(CACHE, JSON.stringify(prefs));
  } catch {
    /* almacenamiento no disponible */
  }
};

/** Pone el color de la app en la página (lo leen los tokens de index.css). */
export const applyAccent = (accent: Accent | undefined) => {
  if (!accent || accent === "blue") delete document.documentElement.dataset.accent;
  else document.documentElement.dataset.accent = accent;
};

/** Al cargar el script, antes de pintar nada. */
export const applyCachedAccent = () => applyAccent(readCache()?.accent);

export const usePreferences = () =>
  useQuery({ queryKey: KEY, queryFn: api.preferences, placeholderData: readCache, staleTime: 60_000 });

/** Mantiene el color de la página y la copia local al día con el servidor
 *  (por si se cambió desde otro dispositivo). Se usa una vez, en la app. */
export function usePreferenceSync() {
  const { data, isPlaceholderData } = usePreferences();
  useEffect(() => {
    if (!data) return;
    applyAccent(data.accent);
    if (!isPlaceholderData) writeCache(data);
  }, [data, isPlaceholderData]);
}

/** Cambia una preferencia; se ve al instante y se guarda en el servidor. */
export function useSetPreferences() {
  const qc = useQueryClient();
  return useMutation({
    // Se envían las preferencias completas (ya con el cambio, que onMutate
    // ha puesto en la caché): si se cambian dos cosas casi a la vez, la
    // última petición no pisa la otra con un valor viejo.
    mutationFn: (changes: Partial<Preferences>) =>
      api.updatePreferences({ ...qc.getQueryData<Preferences>(KEY), ...changes }),
    onMutate: (changes) => {
      const previous = qc.getQueryData<Preferences>(KEY) ?? readCache();
      const next = { accent: "blue" as Accent, menu_order: [], tab_bar: [], ...previous, ...changes };
      qc.setQueryData(KEY, next);
      writeCache(next);
      applyAccent(next.accent);
      return { previous };
    },
    onError: (_e, _changes, ctx) => {
      if (ctx?.previous) {
        qc.setQueryData(KEY, ctx.previous);
        writeCache(ctx.previous);
        applyAccent(ctx.previous.accent);
      }
    },
    onSuccess: (prefs) => {
      qc.setQueryData(KEY, prefs);
      writeCache(prefs);
    },
  });
}
