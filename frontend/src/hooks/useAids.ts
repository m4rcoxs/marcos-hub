import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Aid, AidSummary } from "../lib/types";
import { showToast } from "../stores/toastStore";

const KEY = ["aids"] as const;

export const useAids = () => useQuery({ queryKey: KEY, queryFn: api.aids });

type Changes = Partial<Omit<Aid, "id">>;

/** Cada cambio devuelve la lista entera, que sustituye a la que había.
 *  Cambiar el estado y borrar se ven al instante. */
export function useAidActions() {
  const qc = useQueryClient();
  const settle = {
    onSuccess: (summary: AidSummary) => qc.setQueryData(KEY, summary),
    onError: () => qc.invalidateQueries({ queryKey: KEY }),
  };
  const patchList = (fn: (items: Aid[]) => Aid[]) =>
    qc.setQueryData<AidSummary>(KEY, (old) => old && { ...old, items: fn(old.items) });

  const add = useMutation({
    mutationFn: (aid: Changes & { name: string }) => api.createAid(aid),
    ...settle,
  });
  const edit = useMutation({
    mutationFn: ({ id, ...changes }: { id: number } & Changes) => api.updateAid(id, changes),
    onMutate: ({ id, ...changes }) => patchList((items) => items.map((a) => (a.id === id ? { ...a, ...changes } : a))),
    ...settle,
  });
  const remove = useMutation({
    mutationFn: (aid: Aid) => api.deleteAid(aid.id),
    onMutate: (aid) => patchList((items) => items.filter((a) => a.id !== aid.id)),
    onSuccess: (summary, aid) => {
      qc.setQueryData(KEY, summary);
      // Deshacer la vuelve a crear tal cual: con su estado, su plazo y su sitio.
      showToast(aid.review ? "Propuesta descartada" : "Ayuda eliminada", () => {
        const { id: _old, ...fields } = aid;
        api
          .restoreAid(fields)
          .then((restored) => qc.setQueryData(KEY, restored))
          .catch(settle.onError);
      });
    },
    onError: settle.onError,
  });
  /** "Apuntar el plazo": la entrega sale también en el calendario y en Próximos. */
  const deadline = useMutation({
    mutationFn: (id: number) => api.aidDeadline(id),
    onSuccess: (summary) => {
      qc.setQueryData(KEY, summary);
      qc.invalidateQueries({ queryKey: ["tasks"] });
      showToast("Plazo apuntado en el calendario");
    },
    onError: settle.onError,
  });
  const profile = useMutation({
    mutationFn: (text: string) => api.aidProfile(text),
    ...settle,
  });

  return { add, edit, remove, deadline, profile };
}
