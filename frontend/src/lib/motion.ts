import { useEffect, useState } from "react";

/** Como en iOS: rápido al principio y se posa sin rebotar. */
export const EASE = [0.32, 0.72, 0, 1] as const;

const visible = () => {
  const splash = document.getElementById("splash");
  return !splash || splash.classList.contains("sp-out");
};

/** true cuando ya no hay pantalla de carga encima (splash.js manda
 *  "hub:open" al empezar a irse): las animaciones de entrada (anillos,
 *  cifras, la primera sección) esperan a esto para que se vean. */
export function useAppOpen() {
  const [open, setOpen] = useState(visible);
  useEffect(() => {
    if (open) return;
    const on = () => setOpen(true);
    window.addEventListener("hub:open", on);
    if (visible()) on(); // por si se fue entre el primer pintado y ahora
    return () => window.removeEventListener("hub:open", on);
  }, [open]);
  return open;
}
