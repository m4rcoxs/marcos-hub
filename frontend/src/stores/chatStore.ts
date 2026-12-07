import { create } from "zustand";
import { api } from "../lib/api";
import { queryClient } from "../lib/queryClient";

export interface ToolStep {
  label: string;
  ok: boolean;
}

export interface ChatTurn {
  id: number;
  role: "user" | "assistant";
  content: string;
  steps: ToolStep[];
  error?: boolean;
}

interface ChatState {
  turns: ChatTurn[];
  pending: boolean;
  expanded: boolean;
  setExpanded: (v: boolean) => void;
  /** En el móvil la barra del asistente solo sale al tocar "IA" abajo. */
  open: boolean;
  setOpen: (v: boolean) => void;
  /** Escribiendo en el asistente (con el foco en el campo): en el móvil la
   *  barra de pestañas se aparta para dejarle sitio encima del teclado. */
  typing: boolean;
  setTyping: (v: boolean) => void;
  send: (text: string) => Promise<void>;
  reset: () => void;
}

let nextId = 1;
/** Mensajes que se mandan al servidor: el agente solo usa los últimos (MAX_HISTORY). */
const HISTORY = 12;
/** Lo que el asistente puede cambiar: se refresca al acabar cada respuesta. */
const AI_TOUCHES = ["tasks", "events", "subscriptions", "school", "habits"] as const;
let controller: AbortController | null = null;

export const useChat = create<ChatState>((set, get) => ({
  turns: [],
  pending: false,
  expanded: false,
  setExpanded: (expanded) => set({ expanded }),
  open: false,
  setOpen: (open) => set({ open }),
  typing: false,
  setTyping: (typing) => set({ typing }),

  reset: () => {
    controller?.abort();
    set({ turns: [], pending: false, expanded: false });
  },

  send: async (text) => {
    const content = text.trim();
    if (!content || get().pending) return;

    const user: ChatTurn = { id: nextId++, role: "user", content, steps: [] };
    const reply: ChatTurn = { id: nextId++, role: "assistant", content: "", steps: [] };
    const history = [...get().turns, user]
      .filter((t) => !t.error && t.content)
      .slice(-HISTORY)
      .map(({ role, content }) => ({ role, content }));

    set((s) => ({ turns: [...s.turns, user, reply], pending: true, expanded: true }));

    const patchReply = (fn: (t: ChatTurn) => ChatTurn) =>
      set((s) => ({ turns: s.turns.map((t) => (t.id === reply.id ? fn(t) : t)) }));

    controller = new AbortController();
    try {
      await api.chat(
        history,
        (ev) => {
          if (ev.type === "tool") patchReply((t) => ({ ...t, steps: [...t.steps, { label: ev.label, ok: ev.ok }] }));
          if (ev.type === "message") patchReply((t) => ({ ...t, content: ev.content }));
          if (ev.type === "error") patchReply((t) => ({ ...t, content: ev.message, error: true }));
        },
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        patchReply((t) => ({ ...t, content: (err as Error).message, error: true }));
      }
    } finally {
      set({ pending: false });
      controller = null;
      // En Vercel no hay canal en vivo: lo que haya cambiado el asistente
      // (tareas, notas, suscripciones, hábitos…) se vuelve a pedir aquí.
      for (const key of AI_TOUCHES) queryClient.invalidateQueries({ queryKey: [key] });
    }
  },
}));
