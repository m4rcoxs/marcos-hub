/** La pantalla de carga de index.html (fuera de React: así no se reinicia
 *  al arrancar la app). La anima /splash.js («Estrellas»: puntitos que giran
 *  mientras carga). Se quita una sola vez, cuando la sección abierta ya
 *  tiene sus datos (`SplashGate` en App.tsx), al salir la pantalla de entrar
 *  o, pase lo que pase, a los MAX_WAIT (servidor dormido, sin conexión…).
 *
 *  `hubSplash.finish()` (en splash.js) espera a que la entrada se vea entera,
 *  junta los puntitos en el icono, se queda un momento y abre la app. */

declare global {
  interface Window {
    hubSplash?: { finish(): void };
  }
}

const MAX_WAIT = 12_000;
let leaving = false;

export function hideSplash() {
  const splash = document.getElementById("splash");
  if (!splash || leaving) return;
  leaving = true;
  if (window.hubSplash) return window.hubSplash.finish();
  // Si splash.js no llegó a cargarse, la quita con un fundido.
  splash.classList.add("sp-out");
  window.dispatchEvent(new Event("hub:open"));
  setTimeout(() => splash.remove(), 600);
}

setTimeout(hideSplash, MAX_WAIT);
