import { AnimatePresence } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useSubscriptionActions, useSubscriptions } from "../../hooks/useSubscriptions";
import { cn } from "../../lib/cn";
import type { BillingPeriod, Subscription } from "../../lib/types";
import { anchorOf, type Anchor } from "../../stores/uiStore";
import { XIcon } from "../icons";
import { ConfirmDelete } from "../Popover";
import { TextField } from "../School/Subjects";
import { SkeletonRows } from "../Splash";

const PERIODS: { value: BillingPeriod; label: string }[] = [
  { value: "month", label: "Mes" },
  { value: "year", label: "Año" },
];

const MAX_AMOUNT = 100_000;

const euros = (n: number) => n.toLocaleString("es-ES", { style: "currency", currency: "EUR" });
const plain = (n: number) => n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "9,99" o "9.99" → 9.99; vacío → 0; cualquier otra cosa → undefined (no válido). */
const parseAmount = (text: string): number | undefined => {
  const clean = text.trim().replace(/\s|€/g, "").replace(",", ".");
  if (!clean) return 0;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 && n <= MAX_AMOUNT ? Math.round(n * 100) / 100 : undefined;
};

/** Suscripciones: una sola lista, siempre abierta, y arriba lo que suman
 *  todas al mes y al año (lo calcula el servidor). */
export function SubscriptionsView() {
  const { data, isLoading } = useSubscriptions();
  const actions = useSubscriptionActions();
  const subscriptions = data?.subscriptions ?? [];
  const [name, setName] = useState("");
  // La recién añadida pone el foco en su precio, que es lo siguiente que hay que escribir.
  const [focusId, setFocusId] = useState<number | null>(null);
  // La que se va a borrar, a la espera de confirmación, y dónde se ha pulsado.
  const [deleting, setDeleting] = useState<{ sub: Subscription; anchor: Anchor } | null>(null);

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Suscripciones</p>
      <h1 className="mb-6 flex flex-wrap items-baseline gap-x-6 text-[34px] font-bold leading-tight tracking-tight text-ink tabular-nums">
        <span>
          {euros(data?.monthly_total ?? 0)}
          <span className="ml-1.5 text-[17px] font-semibold tracking-normal text-muted">al mes</span>
        </span>
        <span>
          {euros(data?.yearly_total ?? 0)}
          <span className="ml-1.5 text-[17px] font-semibold tracking-normal text-muted">al año</span>
        </span>
      </h1>

      <section className="card">
        {isLoading && <SkeletonRows />}
        {!isLoading && subscriptions.length === 0 && (
          <p className="py-6 text-center text-[15px] text-muted">
            Añade tus suscripciones para saber cuánto te cuestan.
          </p>
        )}

        {subscriptions.length > 0 && (
          <ul className="divide-y divide-line">
            {subscriptions.map((sub) => (
              <SubscriptionRow
                key={sub.id}
                sub={sub}
                actions={actions}
                autoFocus={sub.id === focusId}
                onDelete={(anchor) => setDeleting({ sub, anchor })}
              />
            ))}
          </ul>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            const before = new Set(subscriptions.map((s) => s.id));
            actions.add.mutate(
              { name: name.trim() },
              {
                onSuccess: (summary) => setFocusId(summary.subscriptions.find((s) => !before.has(s.id))?.id ?? null),
              },
            );
            setName("");
          }}
          className={cn("flex items-center gap-3 px-1 pt-3", subscriptions.length > 0 && "border-t border-line")}
        >
          <span className="grid size-[22px] shrink-0 place-items-center text-2xl font-light leading-none text-accent">
            +
          </span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Añadir suscripción"
            enterKeyHint="done"
            className="w-full bg-transparent py-1.5 text-[15px] text-ink outline-none placeholder:text-muted"
          />
          {name.trim() && (
            <button type="submit" className="text-[15px] font-semibold text-accent active:opacity-60">
              Añadir
            </button>
          )}
        </form>
      </section>

      <AnimatePresence>
        {deleting && (
          <ConfirmDelete
            anchor={deleting.anchor}
            title={`¿Eliminar «${deleting.sub.name}»?`}
            message="Dejará de contar en el gasto total."
            onConfirm={() => actions.remove.mutate(deleting.sub.id)}
            onClose={() => setDeleting(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function SubscriptionRow({
  sub,
  actions,
  autoFocus,
  onDelete,
}: {
  sub: Subscription;
  actions: ReturnType<typeof useSubscriptionActions>;
  autoFocus: boolean;
  onDelete: (anchor: Anchor) => void;
}) {
  // Lo mismo en la otra unidad, para comparar de un vistazo.
  const other = sub.period === "month" ? `${euros(sub.amount * 12)} al año` : `${euros(sub.amount / 12)} al mes`;

  return (
    // En el móvil el nombre ocupa su línea y el precio va debajo, para que no se corte.
    <li className="group flex flex-wrap items-center gap-x-2 gap-y-1.5 py-2.5">
      <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
        <TextField
          value={sub.name}
          label="Nombre de la suscripción"
          onCommit={(name) => name && actions.edit.mutate({ id: sub.id, name })}
          className="w-full py-0.5 text-[15px] font-medium text-ink"
        />
        <div className="truncate text-[13px] tabular-nums text-muted">{other}</div>
      </div>

      <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-end">
        <AmountField
          value={sub.amount}
          label={`Precio de ${sub.name}`}
          autoFocus={autoFocus}
          onCommit={(amount) => actions.edit.mutate({ id: sub.id, amount })}
        />

        {/* Cada cuánto se paga ese precio */}
        <div
          className="flex shrink-0 rounded-[9px] bg-fill p-0.5 text-[13px] font-medium"
          role="group"
          aria-label={`Periodo de ${sub.name}`}
        >
          {PERIODS.map((p) => (
            <button
              key={p.value}
              onClick={() => sub.period !== p.value && actions.edit.mutate({ id: sub.id, period: p.value })}
              aria-pressed={sub.period === p.value}
              className={cn(
                "rounded-[7px] px-2.5 py-1 transition",
                sub.period === p.value ? "bg-surface text-ink shadow-sm dark:bg-faint" : "text-muted hover:text-ink",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>

        <button
          onClick={(e) => onDelete(anchorOf(e.currentTarget))}
          aria-label={`Borrar ${sub.name}`}
          className="grid w-6 shrink-0 place-items-center text-faint transition hover:text-danger pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus:opacity-100"
        >
          <XIcon width={16} height={16} />
        </button>
      </div>
    </li>
  );
}

/** Precio en euros. Acepta coma o punto; se guarda al salir del campo o con Intro. */
function AmountField({
  value,
  label,
  autoFocus,
  onCommit,
}: {
  value: number;
  label: string;
  autoFocus: boolean;
  onCommit: (value: number) => void;
}) {
  const shown = plain(value);
  const [draft, setDraft] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(shown), [shown]);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  return (
    <label
      className={cn(
        "flex w-[5.5rem] shrink-0 items-center rounded-md bg-fill/60 pr-2 text-[15px] ring-accent focus-within:ring-2",
        invalid && "ring-2 !ring-danger",
      )}
    >
      <input
        ref={ref}
        value={draft}
        aria-label={label}
        aria-invalid={invalid}
        inputMode="decimal"
        onChange={(e) => {
          setDraft(e.target.value);
          setInvalid(parseAmount(e.target.value) === undefined);
        }}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => {
          const next = parseAmount(draft);
          setInvalid(false);
          if (next === undefined) return setDraft(shown); // no válido: se deja como estaba
          if (next !== value) onCommit(next);
          setDraft(plain(next));
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="w-full min-w-0 bg-transparent py-1.5 pl-2 text-right font-semibold tabular-nums text-ink outline-none"
      />
      <span className="pl-1 text-muted">€</span>
    </label>
  );
}
