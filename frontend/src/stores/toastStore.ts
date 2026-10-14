import { create } from "zustand";

/** Aviso breve tras una acción ("Tarea completada · Deshacer"). Solo hay
 *  uno a la vez: el nuevo sustituye al anterior (cuya acción ya está hecha
 *  y simplemente deja de poder deshacerse). */
export interface Toast {
  id: number;
  message: string;
  /** Lo que hace "Deshacer". Sin él, el aviso solo informa. */
  undo?: () => void;
}

interface ToastState {
  toast: Toast | null;
  show: (message: string, undo?: () => void) => void;
  dismiss: () => void;
}

let nextId = 1;

export const useToast = create<ToastState>((set) => ({
  toast: null,
  show: (message, undo) => set({ toast: { id: nextId++, message, undo } }),
  dismiss: () => set({ toast: null }),
}));

/** Para usarlo fuera de componentes (p. ej. en el onSuccess de una mutación). */
export const showToast = (message: string, undo?: () => void) => useToast.getState().show(message, undo);
