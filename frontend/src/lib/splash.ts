/** La pantalla de carga de index.html (fuera de React: así no se reinicia
 *  al arrancar la app). Se quita una sola vez, cuando la sección abierta ya
 *  tiene sus datos (`SplashGate` en App.tsx), al salir la pantalla de entrar
 *  o, pase lo que pase, a los MAX_WAIT (servidor dormido, sin conexión…).
 *
 *  Nunca antes de MIN_SHOWN: la entrada (la "M" y los cuatro puntos
 *  llegando de uno en uno, hasta los 2,2 s) se ve entera y giran un poco
 *  (Marcos la quería más pausada). Al quitarla, los puntos frenan justo en
 *  su sitio del logo, aparece el cuadrado azul (queda el icono de la app),
 *  se queda un momento y todo se abre. */

const MIN_SHOWN = 2_900; // desde que se abre la página
const MAX_WAIT = 12_000;
let leaving = false;

/** El ángulo (0-360) en que va ahora un elemento que gira. */
function currentAngle(el: Element) {
  const m = getComputedStyle(el).transform.match(/matrix\(([^,]+),\s*([^,]+)/);
  if (!m) return 0;
  const deg = (Math.atan2(Number(m[2]), Number(m[1])) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/** Fija una animación de CSS donde va y la lleva hasta `to`. */
function settle(el: Element | null, to: string, extra: KeyframeAnimationOptions, from?: string) {
  if (!(el instanceof SVGElement || el instanceof HTMLElement)) return;
  const start = from ?? getComputedStyle(el).transform;
  el.style.animation = "none";
  el.animate([{ transform: start === "none" ? "none" : start }, { transform: to }], { fill: "forwards", ...extra });
}

export function hideSplash() {
  const splash = document.getElementById("splash");
  if (!splash || leaving) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || typeof splash.animate !== "function";
  const early = MIN_SHOWN - performance.now();
  if (!calm && early > 0) {
    leaving = true; // ya está decidido: solo falta que termine la entrada
    setTimeout(() => {
      leaving = false;
      hideSplash();
    }, early);
    return;
  }
  leaving = true;
  const finish = () => splash.remove();

  if (calm) {
    splash.classList.add("sp-out");
    setTimeout(finish, 600);
    return;
  }

  // Los puntos cogen algo de velocidad y frenan en su sitio (hasta la vuelta completa,
  // para que cada color acabe en su esquina).
  const orbit = splash.querySelector(".sp-orbit");
  const angle = orbit ? currentAngle(orbit) : 0;
  let turn = 360 - angle;
  if (turn < 150) turn += 360;
  const spin = Math.round(500 + turn * 1.3);
  settle(orbit, `rotate(${angle + turn}deg)`, { duration: spin, easing: "cubic-bezier(0.45, 0.1, 0.25, 1)" }, `rotate(${angle}deg)`);
  settle(splash.querySelector(".sp-core"), "scale(1)", { duration: 400, easing: "ease-out" });

  // El cuadrado azul aparece cuando los puntos están llegando…
  setTimeout(() => splash.classList.add("sp-done"), Math.max(0, spin - 400));
  // …el icono ya formado se queda un momento y se abre la app.
  setTimeout(() => splash.classList.add("sp-out"), spin + 700);
  setTimeout(finish, spin + 1350);
}

setTimeout(hideSplash, MAX_WAIT);
