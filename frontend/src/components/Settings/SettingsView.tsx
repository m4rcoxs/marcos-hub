import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AreaIcon } from "../Menu/Menu";
import { useEffect, useState, type ReactNode } from "react";
import { usePreferences, useSetPreferences } from "../../hooks/usePreferences";
import { api } from "../../lib/api";
import { cn } from "../../lib/cn";
import { addDays, fmtShortDate, fmtTime, sameDay } from "../../lib/dates";
import { disablePush, enablePush, pushState, type PushState } from "../../lib/push";
import type { Accent } from "../../lib/types";
import { useUI, type Theme } from "../../stores/uiStore";
import { showToast } from "../../stores/toastStore";
import { useConfirmDelete } from "../Popover";
import { Segmented } from "../Segmented";
import { ErrorsSection } from "./ErrorsSection";
import { MenuOrder } from "./MenuOrder";
import { TabBarSettings } from "./TabBarSettings";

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
  const syncCampus = useMutation({
    mutationFn: api.syncCampus,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["status"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
  });

  return (
    <section className="mx-auto max-w-2xl">
      <h1 className="flex items-center gap-3 text-[34px] font-bold leading-tight tracking-tight text-ink"><AreaIcon view="settings" size="lg" />Ajustes</h1>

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

      <SectionTitle>Barra de abajo</SectionTitle>
      <TabBarSettings />

      <PushSection />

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

        <Row label="Campus Virtual">
          <div className="text-right text-[15px]">
            {status?.campus ? (
              <>
                <div className="text-muted">Entregas automáticas</div>
                {status.campus_last_sync && (
                  <div className="text-[13px] tabular-nums text-muted">
                    leído {when(status.campus_last_sync)}
                  </div>
                )}
                {status.campus_error && <div className="text-[13px] text-danger">{status.campus_error}</div>}
                <button
                  onClick={() => syncCampus.mutate()}
                  disabled={syncCampus.isPending}
                  className="mt-1 text-[15px] text-accent active:opacity-60 disabled:opacity-50"
                >
                  {syncCampus.isPending ? "Leyendo…" : "Sincronizar ahora"}
                </button>
              </>
            ) : (
              <div className="text-muted">Sin configurar (CAMPUS_ICAL_URL)</div>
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

      {status?.login && <SessionsSection />}

      <ErrorsSection />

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

const PUSH_NOTES: Record<PushState, string> = {
  on: "Cada mañana te llega a este dispositivo el plan del día. Cada dispositivo se activa por separado.",
  off: "Actívalas para que te llegue a este dispositivo el plan de cada mañana. Cada dispositivo se activa por separado.",
  install:
    "Para que te lleguen al iPhone, añade el HUB a la pantalla de inicio (Compartir → Añadir a pantalla de inicio) y ábrelo desde ahí.",
  denied: "Están bloqueadas en este dispositivo. En el iPhone: Ajustes → Notificaciones → HUB.",
  unsupported: "Este navegador no puede recibir notificaciones. Los avisos siguen saliendo en la campana de arriba.",
};

/** Las notificaciones en ESTE dispositivo (cada uno se activa aparte; en el
 *  iPhone, pedir permiso exige un toque). Los avisos en sí están en la campana. */
function PushSection() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    pushState().then(setState, () => setState("unsupported"));
  }, []);

  const on = state === "on";
  const toggle = () => {
    setBusy(true);
    setError(false);
    (on ? disablePush : enablePush)()
      .then(setState)
      .catch(() => setError(true))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <SectionTitle>Avisos</SectionTitle>
      <div className="card !py-1">
        <Row label="Notificaciones">
          <button
            role="switch"
            aria-checked={on}
            aria-label="Notificaciones en este dispositivo"
            disabled={busy || (state !== "on" && state !== "off")}
            onClick={toggle}
            className={cn(
              "relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50 motion-reduce:transition-none",
              on ? "bg-[#34c759]" : "bg-fill",
            )}
          >
            <span
              className={cn(
                "absolute left-0.5 top-0.5 size-[27px] rounded-full bg-white shadow-[0_3px_8px_rgb(0_0_0/0.15),0_1px_1px_rgb(0_0_0/0.16)] transition-transform duration-200 motion-reduce:transition-none",
                on && "translate-x-5",
              )}
            />
          </button>
        </Row>
      </div>
      {state && (
        <p className={cn("mt-2 px-4 text-[13px]", error ? "text-danger" : "text-muted")}>
          {error ? "No se han podido activar. Prueba otra vez." : PUSH_NOTES[state]}
        </p>
      )}
    </>
  );
}

/** "Hoy, 18:30", "Ayer, 09:10" o "3 dic". */
function when(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  if (sameDay(d, today)) return `hoy, ${fmtTime(d)}`;
  if (sameDay(d, addDays(today, -1))) return `ayer, ${fmtTime(d)}`;
  return fmtShortDate(d);
}

/** Dónde está abierto el HUB. Si alguien entra desde un dispositivo nuevo
 *  llega un aviso a la campana; desde aquí se le echa. */
function SessionsSection() {
  const qc = useQueryClient();
  const { data: sessions } = useQuery({ queryKey: ["auth", "sessions"], queryFn: api.sessions });
  const confirm = useConfirmDelete();
  const closeOthers = useMutation({
    mutationFn: api.closeOtherSessions,
    onSuccess: (left) => {
      qc.setQueryData(["auth", "sessions"], left);
      showToast("Sesiones cerradas");
    },
  });
  const others = (sessions ?? []).filter((s) => !s.current).length;

  return (
    <>
      <SectionTitle>Sesiones</SectionTitle>
      <div className="card divide-y divide-line !py-1">
        {(sessions ?? []).map((s, i) => (
          <div key={i} className="flex items-center justify-between gap-4 py-3">
            <div className="min-w-0">
              <p className="text-[17px] text-ink">{s.device}</p>
              <p className="text-[13px] text-muted">
                {[s.place, s.current ? "Este dispositivo" : `último uso ${when(s.last_seen)}`].filter(Boolean).join(" · ")}
              </p>
            </div>
            <span className="shrink-0 text-[13px] tabular-nums text-muted">desde {when(s.created_at)}</span>
          </div>
        ))}
        {others > 0 && (
          <button
            onClick={(e) =>
              confirm.ask(e.currentTarget, {
                title: "¿Cerrar las demás sesiones?",
                message: "Habrá que volver a poner la contraseña en esos dispositivos.",
                confirmLabel: "Cerrar sesiones",
                onConfirm: () => closeOthers.mutate(),
              })
            }
            className="w-full py-3 text-left text-[17px] text-danger active:opacity-60"
          >
            Cerrar las demás sesiones
          </button>
        )}
      </div>
      <p className="mt-2 px-4 text-[13px] text-muted">
        Si alguien entra desde un dispositivo nuevo, te llega un aviso a la campana.
      </p>
      {confirm.dialog}
    </>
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
