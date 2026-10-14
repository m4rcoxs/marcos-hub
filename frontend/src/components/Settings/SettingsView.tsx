import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { api } from "../../lib/api";
import { cn } from "../../lib/cn";
import { useUI, type Theme } from "../../stores/uiStore";

const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "Sistema" },
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
];

export function SettingsView() {
  const { theme, setTheme } = useUI();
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
      <h1 className="mb-6 text-[34px] font-bold leading-tight tracking-tight text-ink">Ajustes</h1>

      <div className="card divide-y divide-line !py-1">
      <Row label="Tema">
        <div className="flex rounded-[9px] bg-fill p-0.5 text-[13px] font-medium">
          {THEMES.map((t) => (
            <button
              key={t.value}
              onClick={() => setTheme(t.value)}
              className={cn("rounded-[7px] px-3 py-1 transition", theme === t.value ? "bg-surface text-ink shadow-sm dark:bg-faint" : "text-muted hover:text-ink")}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Row>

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
              check-ins {[status.checkin_morning, status.checkin_evening].filter(Boolean).join(" y ") || "desactivados"}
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

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3.5">
      <span className="text-[17px] text-ink">{label}</span>
      {children}
    </div>
  );
}
