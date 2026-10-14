import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { BillingPeriod, SubscriptionSummary } from "../lib/types";
import { showToast } from "../stores/toastStore";

const KEY = ["subscriptions"] as const;

export const useSubscriptions = () => useQuery({ queryKey: KEY, queryFn: api.listSubscriptions });

type Changes = Partial<{ name: string; amount: number; period: BillingPeriod }>;

/** Cada cambio devuelve la lista entera con los totales recalculados por el
 *  servidor, que sustituye a la que había. Editar y borrar se ven al
 *  instante; los totales llegan con la respuesta. */
export function useSubscriptionActions() {
  const qc = useQueryClient();
  const settle = {
    onSuccess: (summary: SubscriptionSummary) => qc.setQueryData(KEY, summary),
    onError: () => qc.invalidateQueries({ queryKey: KEY }),
  };
  const patchList = (fn: (subs: SubscriptionSummary["subscriptions"]) => SubscriptionSummary["subscriptions"]) =>
    qc.setQueryData<SubscriptionSummary>(KEY, (old) => old && { ...old, subscriptions: fn(old.subscriptions) });

  const add = useMutation({
    mutationFn: (sub: { name: string; amount?: number; period?: BillingPeriod }) => api.createSubscription(sub),
    ...settle,
  });
  const edit = useMutation({
    mutationFn: ({ id, ...changes }: { id: number } & Changes) => api.updateSubscription(id, changes),
    onMutate: ({ id, ...changes }) => patchList((subs) => subs.map((s) => (s.id === id ? { ...s, ...changes } : s))),
    ...settle,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteSubscription(id),
    onMutate: (id) => {
      const sub = qc.getQueryData<SubscriptionSummary>(KEY)?.subscriptions.find((s) => s.id === id);
      patchList((subs) => subs.filter((s) => s.id !== id));
      return { sub };
    },
    onSuccess: (summary, _id, ctx) => {
      qc.setQueryData(KEY, summary);
      const sub = ctx?.sub;
      if (!sub) return;
      // Deshacer la vuelve a crear con el mismo nombre, precio y periodo.
      showToast("Suscripción eliminada", () => {
        api
          .createSubscription({ name: sub.name, amount: sub.amount, period: sub.period })
          .then((restored) => qc.setQueryData(KEY, restored))
          .catch(() => qc.invalidateQueries({ queryKey: KEY }));
      });
    },
    onError: settle.onError,
  });

  return { add, edit, remove };
}
