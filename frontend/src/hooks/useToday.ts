import { useEffect, useState } from "react";
import { addDays, sameDay, startOfDay } from "../lib/dates";

/** El día de hoy, que cambia solo a las 00:00. También se comprueba al
 *  volver a la app: en el móvil los temporizadores se duermen en segundo plano. */
export function useToday(): Date {
  const [today, setToday] = useState(() => startOfDay(new Date()));

  useEffect(() => {
    const check = () => setToday((prev) => (sameDay(prev, new Date()) ? prev : startOfDay(new Date())));
    const timer = setTimeout(check, addDays(today, 1).getTime() - Date.now() + 1000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [today]);

  return today;
}
