import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "motion/react";
import { lazy, Suspense, useEffect, useRef } from "react";
import { Calendar } from "./components/Calendar/Calendar";
import { EntregaMenu } from "./components/Calendar/EntregaMenu";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Home } from "./components/Home/Home";
import { Upcoming } from "./components/Calendar/Upcoming";
import { ChatBar } from "./components/ChatBar/ChatBar";
import { Login } from "./components/Login";
import { AreaIcon, MenuButton, Sidebar } from "./components/Menu/Menu";
import { NoticeBell } from "./components/Notices/NoticeBell";
import { TodayPlan } from "./components/Notices/TodayPlan";
import { SkeletonRows } from "./components/Splash";
import { ToastHost } from "./components/Toast";
import { useMobile } from "./hooks/useMobile";
import { usePreferenceSync } from "./hooks/usePreferences";
import { useServerEvents } from "./hooks/useServerEvents";
import { useToday } from "./hooks/useToday";
import { api, setUnauthorizedHandler } from "./lib/api";
import { fmtLongDate, sameDay } from "./lib/dates";
import { EASE, useAppOpen } from "./lib/motion";
import { hideSplash } from "./lib/splash";
import { applyTheme, useUI } from "./stores/uiStore";

// Las secciones se descargan al entrar en ellas: así la app abre antes, con
// solo lo que hace falta para la pantalla de inicio.
const named = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => load().then((module) => ({ default: module[name] })));
const NewsView = named(() => import("./components/News/NewsView"), "NewsView");
const Subjects = named(() => import("./components/School/Subjects"), "Subjects");
const TaskBoard = named(() => import("./components/TaskBoard/TaskBoard"), "TaskBoard");
const TaskCenter = named(() => import("./components/TaskCenter/TaskCenter"), "TaskCenter");
const ProjectsView = named(() => import("./components/Projects/ProjectsView"), "ProjectsView");
const HabitsView = named(() => import("./components/Habits/HabitsView"), "HabitsView");
const SubscriptionsView = named(() => import("./components/Subscriptions/SubscriptionsView"), "SubscriptionsView");
const AidsView = named(() => import("./components/Aids/AidsView"), "AidsView");
const SettingsView = named(() => import("./components/Settings/SettingsView"), "SettingsView");
// Solo en el móvil: el cristal de la barra pesa y el portátil no lo usa.
const TabBar = named(() => import("./components/TabBar/TabBar"), "TabBar");

/** Mientras llega una sección: el mismo esqueleto que usan las listas. */
const SectionLoading = () => (
  <div className="card mx-auto max-w-3xl">
    <SkeletonRows />
  </div>
);

const SESSION_FLAG = "hub-had-session";
const hadSession = () => {
  try {
    return localStorage.getItem(SESSION_FLAG) === "1";
  } catch {
    return false;
  }
};
const rememberSession = (value: boolean) => {
  try {
    localStorage.setItem(SESSION_FLAG, value ? "1" : "0");
  } catch {
    /* almacenamiento no disponible */
  }
};

const greeting = () => {
  const h = new Date().getHours();
  if (h < 6) return "Buenas noches";
  if (h < 13) return "Buenos días";
  if (h < 21) return "Buenas tardes";
  return "Buenas noches";
};

export default function App() {
  const qc = useQueryClient();
  const theme = useUI((s) => s.theme);
  const auth = useQuery({ queryKey: ["auth"], queryFn: api.me, staleTime: Infinity });

  // Si una petición devuelve 401 (sesión caducada), se vuelve a la pantalla de entrada.
  useEffect(() => setUnauthorizedHandler(() => qc.invalidateQueries({ queryKey: ["auth"] })), [qc]);

  // Si el tema es "Sistema", sigue los cambios del sistema operativo.
  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  // Se recuerda si la última vez había sesión, para no esperar al servidor
  // (que puede tardar unos segundos en despertar) antes de pintar la app.
  const authenticated = auth.data?.authenticated;
  useEffect(() => {
    if (authenticated !== undefined) rememberSession(authenticated);
  }, [authenticated]);

  // Sin conexión con el servidor: fuera la pantalla de carga, que se vea el aviso.
  useEffect(() => {
    if (auth.isError) hideSplash();
  }, [auth.isError]);

  // Mientras, se ve la pantalla de carga de index.html (fuera de React).
  if (auth.isPending) return hadSession() ? <Shell /> : null;
  if (auth.isError) {
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <p className="text-[17px] font-semibold text-ink">No se puede conectar con el servidor</p>
          <button onClick={() => auth.refetch()} className="mt-3 text-[17px] text-accent active:opacity-60">
            Reintentar
          </button>
        </div>
      </div>
    );
  }
  return auth.data.authenticated ? <Shell /> : <Login />;
}

/** Quita la pantalla de carga cuando la sección abierta ya está pintada (va
 *  dentro del Suspense: no existe mientras se descarga su código) y no
 *  queda nada pidiéndose al servidor (también la sesión). Antes la app
 *  entraba enseguida y se veía vacía hasta que llegaban los datos. */
function SplashGate() {
  const fetching = useIsFetching();
  useEffect(() => {
    if (fetching > 0) return;
    const timer = setTimeout(hideSplash, 150); // por si enseguida se pide algo más
    return () => clearTimeout(timer);
  }, [fetching]);
  return null;
}

function Shell() {
  useServerEvents();
  usePreferenceSync();
  const qc = useQueryClient();
  const { view, sidebarOpen } = useUI();
  const open = useAppOpen();
  const mobile = useMobile();
  const reduceMotion = useReducedMotion();
  // La primera sección (al abrir la app) aparece con un fundido; las
  // siguientes, con un fundido y una leve subida (las eligió Marcos: C1 y A2).
  const entered = useRef(false);

  // Con la app abierta de un día para otro, la fecha de Inicio avanza sola y
  // el calendario, si estaba en "hoy", pasa al nuevo hoy.
  const today = useToday();
  const lastDay = useRef(today);
  useEffect(() => {
    const previous = lastDay.current;
    lastDay.current = today;
    if (previous === today) return;
    const { cursorDate, setCursorDate } = useUI.getState();
    if (sameDay(cursorDate, previous)) setCursorDate(today);
  }, [today]);

  // El calendario se pinta al instante con lo último que se guardó; al abrir
  // la app (o volver a ella) se pide ponerlo al día con iCloud en segundo plano.
  useEffect(() => {
    const sync = () => {
      if (document.visibilityState !== "visible") return;
      api
        .syncCalendar()
        .then((r) => {
          if (r.changed) qc.invalidateQueries({ queryKey: ["events"] });
        })
        .catch(() => {
          /* sin conexión o sin sesión: se queda lo que hay */
        });
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [qc]);

  return (
    <div className="flex min-h-dvh">
      {/* Franja fija, opaca y de lado a lado bajo la barra de la hora: la app
          instalada en el iPad difumina la parte de arriba salvo que encuentre
          algo así pegado al borde (fijo, ≥ 90 % del ancho, fondo liso, sin
          pointer-events: none). La cabecera no vale: la barra lateral la
          parte. Tiene que medir más de 10 px: en la app instalada, al menos 12
          (la barra de estado suele medir 0 para la web, y entonces no servía);
          en el navegador, lo que la barra de estado (casi siempre 0). Por
          debajo del menú abierto (z-50) y por encima de la cabecera. */}
      <div
        aria-hidden
        className="fixed inset-x-0 top-0 z-[45] h-[env(safe-area-inset-top)] bg-bg [@media(display-mode:standalone)]:h-[max(env(safe-area-inset-top),12px)]"
      />
      <Sidebar />

      <div className="min-w-0 flex-1">
        {/* Cabecera opaca, sin difuminado: Marcos no quiere ver nada borroso
            arriba al desplazar. Empieza con el hueco de la barra de estado (en
            el iPad la app instalada se pinta debajo de la hora; en el iPhone
            mide 0). */}
        {/* En el móvil no hay botón del menú (se navega con la barra de
            abajo): la cabecera no ocupa sitio y la campana, sin fondo (Marcos
            no quiso un círculo), va a la altura de la primera línea de cada
            sección y se desplaza con la página. Todo empieza bajo la franja
            de arriba (≥ 12 px en la app instalada: si no, la tapaba). */}
        <header className="sticky top-0 z-20 bg-bg pt-[env(safe-area-inset-top)] max-md:static max-md:h-0 max-md:bg-transparent max-md:pt-0">
          <div className="flex h-14 items-center px-3 sm:px-5 max-md:absolute max-md:inset-x-0 max-md:z-20 max-md:top-[calc(max(env(safe-area-inset-top),12px)+0.8rem)] max-md:pointer-events-none max-md:h-10 max-md:px-2">
            {!sidebarOpen && (
              <div className="max-md:hidden">
                <MenuButton />
              </div>
            )}
            {/* En el móvil la franja cruza la página: solo la campana recoge
                toques (si no, tapaba el ↻ de Noticias). */}
            <div className="pointer-events-auto ml-auto">
              <NoticeBell />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 pb-44 sm:px-8 max-md:pt-[calc(max(env(safe-area-inset-top),12px)+1.5rem)]">
          {/* `key`: al cambiar de sección se vuelve a intentar aunque la anterior fallara. */}
          <ErrorBoundary key={view}>
            <motion.div
              initial={{ opacity: 0, y: entered.current && !reduceMotion ? 10 : 0 }}
              animate={open ? { opacity: 1, y: 0 } : undefined}
              transition={{ duration: 0.32, ease: EASE }}
              onAnimationComplete={() => (entered.current = true)}
            >
            <Suspense fallback={<SectionLoading />}>
              {view === "dashboard" && (
                <>
                  <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">
                    {fmtLongDate(today)}
                  </p>
                  <h1 className="mb-6 text-[34px] font-bold leading-tight tracking-tight text-ink">
                    {greeting()}, Marcos
                  </h1>
                  <Home />
                </>
              )}
              {view === "school" && (
                <>
                  <h1 className="mb-6 flex items-center gap-3 text-[34px] font-bold leading-tight tracking-tight text-ink"><AreaIcon view="school" size="lg" />Escolar</h1>
                  {/* Sin la lista de tareas (están en Inicio y en el Centro de tareas):
                      el plan de hoy, lo próximo y el calendario debajo. */}
                  <div className="space-y-10">
                    <TodayPlan />
                    <Upcoming />
                    <Calendar />
                  </div>
                </>
              )}
              {view === "grades" && (
                <div className="mx-auto max-w-3xl">
                  <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Escolar</p>
                  <h1 className="mb-6 flex items-center gap-3 text-[34px] font-bold leading-tight tracking-tight text-ink"><AreaIcon view="grades" size="lg" />Notas</h1>
                  <Subjects />
                </div>
              )}
              {view === "tasks" && (
                <div className="mx-auto max-w-3xl">
                  <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Escolar</p>
                  <h1 className="mb-6 flex items-center gap-3 text-[34px] font-bold leading-tight tracking-tight text-ink"><AreaIcon view="tasks" size="lg" />Centro de tareas</h1>
                  <TaskCenter />
                </div>
              )}
              {view === "taskboard" && (
                <div className="mx-auto max-w-6xl">
                  <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Escolar</p>
                  <h1 className="mb-6 flex items-center gap-3 text-[34px] font-bold leading-tight tracking-tight text-ink"><AreaIcon view="taskboard" size="lg" />Tablero</h1>
                  <TaskBoard />
                </div>
              )}
              {view === "subscriptions" && <SubscriptionsView />}
              {view === "news" && <NewsView />}
              {view === "projects" && <ProjectsView />}
              {view === "habits" && <HabitsView />}
              {view === "aids" && <AidsView />}
              {view === "settings" && <SettingsView />}
              <SplashGate />
            </Suspense>
            </motion.div>
          </ErrorBoundary>
        </main>

        <ChatBar />
        {mobile && (
          <Suspense>
            <TabBar />
          </Suspense>
        )}
      </div>

      <EntregaMenu />
      <ToastHost />
    </div>
  );
}
