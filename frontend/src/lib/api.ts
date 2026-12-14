import type {
  Aid,
  AidSummary,
  AppStatus,
  AuthSessionInfo,
  AuthState,
  BillingPeriod,
  CalEvent,
  ChatStreamEvent,
  ErrorEntry,
  GradeMode,
  HabitWeek,
  NewHabit,
  NewsDigest,
  Notice,
  Notices,
  Preferences,
  Project,
  Subject,
  SubscriptionSummary,
  Task,
  TaskColor,
} from "./types";

/** Error del servidor con su código (401, 422, 500…), para explicarlo bien. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Lo registra App: qué hacer cuando el servidor dice que la sesión ya no vale. */
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (res.status === 401 && !path.startsWith("/api/auth/")) onUnauthorized();
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = (await res.json()).detail;
      // Un 422 de validación trae una lista de fallos, no una frase.
      if (typeof body === "string") detail = body;
      else if (res.status === 422) detail = "algún dato no es válido";
    } catch {
      /* respuesta sin JSON */
    }
    throw new ApiError(detail, res.status);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (body: unknown) => JSON.stringify(body);

export const api = {
  // ── Tareas ──
  whatNow: () => request<{ text: string }>("/api/now", { method: "POST" }),
  quickTask: (text: string) => request<Task>("/api/tasks/quick", { method: "POST", body: json({ text }) }),
  listTasks: (archived = false) => request<Task[]>(`/api/tasks?archived=${archived}`),
  createTask: (task: {
    title: string;
    notes?: string | null;
    planned_date?: string | null;
    due_date?: string | null;
    color?: TaskColor;
    parent_id?: number | null;
  }) =>
    request<Task>("/api/tasks", { method: "POST", body: json(task) }),
  // En las fechas, null significa "quitar la fecha".
  updateTask: (
    id: number,
    changes: Partial<{
      title: string;
      completed: boolean;
      in_progress: boolean;
      due_date: string | null;
      planned_date: string | null;
      color: TaskColor;
    }>,
  ) =>
    request<Task>(`/api/tasks/${id}`, { method: "PATCH", body: json(changes) }),
  moveTask: (id: number, prev_id: number | null, next_id: number | null) =>
    request<Task>(`/api/tasks/${id}/move`, { method: "POST", body: json({ prev_id, next_id }) }),
  deleteTask: (id: number) => request<void>(`/api/tasks/${id}`, { method: "DELETE" }),

  // ── Calendario ──
  listEvents: (start: Date, end: Date) =>
    request<CalEvent[]>(
      `/api/calendar/events?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`,
    ),
  /** Pone al día la caché de iCloud; `force` se salta el margen entre sincronizaciones. */
  syncCalendar: (force = false) =>
    request<{ changed: boolean }>(`/api/calendar/sync?force=${force}`, { method: "POST" }),

  status: () => request<AppStatus>("/api/status"),
  syncCampus: () =>
    request<Pick<AppStatus, "campus" | "campus_last_sync" | "campus_error">>("/api/calendar/campus", { method: "POST" }),

  // ── Escolar ── (las rutas de exámenes devuelven la asignatura ya recalculada)
  listSubjects: () => request<Subject[]>("/api/school/subjects"),
  createSubject: (name: string) =>
    request<Subject>("/api/school/subjects", { method: "POST", body: json({ name }) }),
  updateSubject: (id: number, changes: Partial<{ name: string; mode: GradeMode }>) =>
    request<Subject>(`/api/school/subjects/${id}`, { method: "PATCH", body: json(changes) }),
  deleteSubject: (id: number) => request<void>(`/api/school/subjects/${id}`, { method: "DELETE" }),
  addExam: (subjectId: number, exam: Partial<{ name: string; grade: number | null; weight: number | null }>) =>
    request<Subject>(`/api/school/subjects/${subjectId}/exams`, { method: "POST", body: json(exam) }),
  // En nota y peso, null significa "borrar el valor".
  updateExam: (id: number, changes: Partial<{ name: string; grade: number | null; weight: number | null }>) =>
    request<Subject>(`/api/school/exams/${id}`, { method: "PATCH", body: json(changes) }),
  deleteExam: (id: number) => request<Subject>(`/api/school/exams/${id}`, { method: "DELETE" }),

  // ── Suscripciones ── (cada ruta devuelve la lista entera con los totales)
  listSubscriptions: () => request<SubscriptionSummary>("/api/subscriptions"),
  createSubscription: (sub: { name: string; amount?: number; period?: BillingPeriod }) =>
    request<SubscriptionSummary>("/api/subscriptions", { method: "POST", body: json(sub) }),
  updateSubscription: (id: number, changes: Partial<{ name: string; amount: number; period: BillingPeriod }>) =>
    request<SubscriptionSummary>(`/api/subscriptions/${id}`, { method: "PATCH", body: json(changes) }),
  deleteSubscription: (id: number) =>
    request<SubscriptionSummary>(`/api/subscriptions/${id}`, { method: "DELETE" }),

  // ── Hábitos ── (cada ruta devuelve la semana que se está viendo, ya recalculada)
  habits: (week: string) => request<HabitWeek>(`/api/habits?week=${week}`),
  createHabit: (habit: NewHabit, week: string) =>
    request<HabitWeek>(`/api/habits?week=${week}`, { method: "POST", body: json(habit) }),
  updateHabit: (id: number, changes: Partial<Omit<NewHabit, "days">>, week: string) =>
    request<HabitWeek>(`/api/habits/${id}?week=${week}`, { method: "PATCH", body: json(changes) }),
  deleteHabit: (id: number, week: string) =>
    request<HabitWeek & { deleted: NewHabit }>(`/api/habits/${id}?week=${week}`, { method: "DELETE" }),
  setHabitDay: (id: number, day: string, done: boolean, week: string) =>
    request<HabitWeek>(`/api/habits/${id}/days/${day}?week=${week}`, { method: "PUT", body: json({ done }) }),

  // ── Avisos ── (el plan de la mañana, el resumen del domingo) y su envío al móvil
  notices: () => request<Notices>("/api/notices"),
  readNotices: () => request<Notices>("/api/notices/read", { method: "POST" }),
  removeNotice: (id: number) => request<Notices>(`/api/notices/${id}`, { method: "DELETE" }),
  restoreNotice: ({ id: _id, ...notice }: Notice) =>
    request<Notices>("/api/notices/restore", { method: "POST", body: JSON.stringify(notice) }),
  pushKey: () => request<{ key: string }>("/api/push/key"),
  pushSubscribe: (subscription: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    request<{ ok: boolean; delivered: boolean }>("/api/push/subscribe", { method: "POST", body: json(subscription) }),
  pushUnsubscribe: (endpoint: string) =>
    request<{ ok: boolean }>("/api/push/unsubscribe", { method: "POST", body: json({ endpoint }) }),

  // ── Proyectos ── (solo la web: ni el asistente ni Telegram los ven)
  listProjects: () => request<Project[]>("/api/projects"),
  createProject: (project: Partial<Omit<Project, "id">> & { name: string }) =>
    request<Project>("/api/projects", { method: "POST", body: json(project) }),
  updateProject: (id: number, changes: Partial<Omit<Project, "id">>) =>
    request<Project>(`/api/projects/${id}`, { method: "PATCH", body: json(changes) }),
  deleteProject: (id: number) => request<void>(`/api/projects/${id}`, { method: "DELETE" }),

  // ── Ayudas ── (solo la web; cada cambio devuelve la lista entera)
  aids: () => request<AidSummary>("/api/aids"),
  createAid: (aid: Partial<Omit<Aid, "id">> & { name: string }) =>
    request<AidSummary>("/api/aids", { method: "POST", body: json(aid) }),
  updateAid: (id: number, changes: Partial<Omit<Aid, "id">>) =>
    request<AidSummary>(`/api/aids/${id}`, { method: "PATCH", body: json(changes) }),
  deleteAid: (id: number) => request<AidSummary>(`/api/aids/${id}`, { method: "DELETE" }),
  restoreAid: (aid: Omit<Aid, "id">) => request<AidSummary>("/api/aids/restore", { method: "POST", body: json(aid) }),
  aidDeadline: (id: number) => request<AidSummary>(`/api/aids/${id}/deadline`, { method: "POST" }),
  aidProfile: (profile: string) => request<AidSummary>("/api/aids/profile", { method: "PUT", body: json({ profile }) }),

  // ── Noticias ── (si a su hora aún no está hecho, el servidor lo prepara al pedirlo)
  news: () => request<NewsDigest>("/api/news"),
  refreshNews: () => request<NewsDigest>("/api/news/refresh", { method: "POST" }),

  // ── Preferencias ── (color y orden del menú, iguales en todos los dispositivos)
  preferences: () => request<Preferences>("/api/preferences"),
  updatePreferences: (changes: Partial<Preferences>) =>
    request<Preferences>("/api/preferences", { method: "PATCH", body: json(changes) }),

  // ── Sesión ──
  me: () => request<AuthState>("/api/auth/me"),
  login: (password: string) =>
    request<AuthState>("/api/auth/login", {
      method: "POST",
      // Un iPad dice ser un Mac salvo por la pantalla táctil; la app instalada no se distingue de Safari.
      body: json({
        password,
        touch: navigator.maxTouchPoints > 1,
        standalone:
          matchMedia("(display-mode: standalone)").matches ||
          (navigator as Navigator & { standalone?: boolean }).standalone === true,
      }),
    }),
  sessions: () => request<AuthSessionInfo[]>("/api/auth/sessions"),
  closeOtherSessions: () => request<AuthSessionInfo[]>("/api/auth/sessions/close-others", { method: "POST" }),
  logout: () => request<AuthState>("/api/auth/logout", { method: "POST" }),

  // ── Errores ── (Ajustes → Errores; los de la web se mandan con lib/reportError)
  errors: () => request<ErrorEntry[]>("/api/errors"),
  resolveError: (id: number) => request<ErrorEntry[]>(`/api/errors/${id}/resolve`, { method: "POST" }),
  reopenError: (id: number) => request<ErrorEntry[]>(`/api/errors/${id}/reopen`, { method: "POST" }),

  // ── Chat (NDJSON en streaming) ──
  async chat(
    messages: { role: "user" | "assistant"; content: string }[],
    onEvent: (ev: ChatStreamEvent) => void,
    signal?: AbortSignal,
  ) {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: json({ messages }),
      signal,
    });
    if (res.status === 401) onUnauthorized();
    if (!res.ok || !res.body) throw new Error(`Error ${res.status} al hablar con el agente`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) onEvent(JSON.parse(line) as ChatStreamEvent);
      }
    }
    if (buffer.trim()) onEvent(JSON.parse(buffer) as ChatStreamEvent);
  },
};
