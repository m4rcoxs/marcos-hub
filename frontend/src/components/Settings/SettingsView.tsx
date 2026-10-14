import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { usePreferences, useSetPreferences } from "../../hooks/usePreferences";
import { api } from "../../lib/api";
import { cn } from "../../lib/cn";
import type { Accent } from "../../lib/types";
import { useUI, type Theme } from "../../stores/uiStore";
import { Segmented } from "../Segmented";
import { MenuOrder } from "./MenuOrder";

const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "Sistema" },
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
];

/** Colores de sistema de Apple para la app. Los eventos del calendario de
 *  Apple siguen siempre en azul, elijas el que elijas. */
const ACCENTS: { value: Accent; label: string; color: string }[] = [
  { value: "blue", label: "Azul", color: "#007aff" },
  { value: "purple", label: "Morado", color: "#af52de" },
  { value: "pink", label: "Rosa", color: "#ff2d55" },
  { value: "orange", label: "Naranja", color: "#ff9500" },
  { value: "green", label: "Verde", color: "#34c759" },
  { value: "graphite", label: "Grafito", color: "#8e8e93" },
];

export function SettingsView() {
  const { theme, setTheme } = useUI();
  const accent = usePreferences().data?.accent ?? "blue";
  const setPrefs = useSetPreferences();
  const qc = useQueryClient();
  const { data: status } = useQuery({ queryKey: ["status"], queryFn: api.status, refetchInterval: 30_000 });
  const sync = useMutation({
    mutationFn: () => api.syncCalendar(true),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["status"] });
      qc.invalidateQueries({ queryKey: ["events"] });
    },
  });

  return (
    <section className="mx-auto max-w-2xl">
      <h1 className="text-[34px] font-bold leading-tight tracking-tight text-ink">Ajustes</h1>

      <SectionTitle>Apariencia</SectionTitle>
      <div className="card divide-y divide-line !py-1">
        <Row label="Tema">
          <Segmented label="Tema" options={THEMES} value={theme} onChange={setTheme} />
        </Row>
        <Row label="Color">
          <div className="flex items-center gap-2.5" role="radiogroup" aria-label="Color de la app">
            {ACCENTS.map((a) => (
              <button
                key={a.value}
                role="radio"
                aria-checked={accent === a.value}
                aria-label={a.label}
                title={a.label}
                onClick={() => accent !== a.value && setPrefs.mutate({ accent: a.value })}
                style={{ background: a.color, ["--tw-ring-color" as string]: a.color }}
                className={cn(
                  "grid size-7 place-items-center rounded-full transition active:scale-90",
                  accent === a.value && "ring-2 ring-offset-2 ring-offset-surface",
                )}
              >
                {accent === a.value && <span className="size-2 rounded-full bg-white" />}
              </button>
            ))}
          </div>
        </Row>
      </div>
      <p className="mt-2 px-4 text-[13px] text-muted">Los eventos de tu calendario de Apple siguen siempre en azul.</p>

      <SectionTitle>Menú lateral</SectionTitle>
      <MenuOrder />

      <SectionTitle>Conexiones</SectionTitle>
      <div className="card divide-y divide-line !py-1">
        <Row label="Calendario">
          <div className="text-right text-[15px]">
            <div className="text-muted">{status?.calendar_source === "icloud" ? "iCloud" : "Local (sin iCloud)"}</div>
            {status?.calendar_last_sync && (
              <div className="text-[13px] tabular-nums text-muted">
                última sync {new Date(status.calendar_last_sync).toLocaleTimeString("es-ES")}
              </div>
            )}
            {status?.calendar_error && <div className="text-[13px] text-danger">{status.calendar_error}</div>}
            {status?.calendar_source === "icloud" && (
              <button
                onClick={() => sync.mutate()}
                disabled={sync.isPending}
                className="mt-1 text-[15px] text-accent active:opacity-60 disabled:opacity-50"
              >
                {sync.isPending ? "Sincronizando…" : "Sincronizar ahora"}
              </button>
            )}
          </div>
        </Row>

        <Row label="Agente IA">
          <div className="text-right text-[15px]">
            {status?.llm_provider ? (
              <>
                <div className="text-muted">{status.llm_provider}</div>
                <div className="text-[13px] text-muted">{status.llm_model}</div>
                {status.llm_backup.length > 0 && (
                  <div className="text-[13px] text-muted">De reserva: {status.llm_backup.join(", ")}</div>
                )}
              </>
            ) : (
              <div className="text-muted">Sin configurar (LLM_API_KEY)</div>
            )}
          </div>
        </Row>

        <Row label="Telegram">
          <div className="text-right text-[15px]">
            <div className="text-muted">
              {status?.telegram === "on"
                ? status.telegram_mode === "webhook"
                  ? "Conectado (webhook)"
                  : "Conectado"
                : status?.telegram === "needs_chat_id"
                  ? "Falta TELEGRAM_CHAT_ID: escribe al bot"
                  : "Sin configurar (TELEGRAM_BOT_TOKEN)"}
            </div>
            {status?.telegram === "on" && (
              <div className="text-[13px] tabular-nums text-muted">
                check-ins{" "}
                {[status.checkin_morning, status.checkin_evening].filter(Boolean).join(" y ") || "desactivados"}
              </div>
            )}
            {status?.telegram_error && <div className="text-[13px] text-danger">{status.telegram_error}</div>}
          </div>
        </Row>
      </div>

      {status?.login && (
        <div className="card mt-5 !py-1">
          <button
            onClick={() => api.logout().then(() => qc.invalidateQueries())}
            className="w-full py-3 text-left text-[17px] text-danger active:opacity-60"
          >
            Cerrar sesión
          </button>
        </div>
      )}

      <p className="mt-3 px-5 text-[13px] leading-relaxed text-muted">
        Las credenciales se configuran en el servidor y nunca llegan al navegador.
      </p>
    </section>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 mt-7 px-4 text-[13px] font-semibold uppercase tracking-wide text-muted">{children}</h2>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3.5">
      <span className="text-[17px] text-ink">{label}</span>
      {children}
    </div>
  );
}
