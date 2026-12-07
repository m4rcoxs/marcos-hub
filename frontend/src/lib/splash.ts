/** La pantalla de carga de index.html (fuera de React: así no se reinicia
 *  al arrancar la app). Se quita una sola vez, cuando la sección abierta ya
 *  tiene sus datos (`SplashGate` en App.tsx), al salir la pantalla de entrar
 *  o, pase lo que pase, a los MAX_WAIT (servidor dormido, sin conexión…).
 *
 *  Al quitarla, los puntos que giraban frenan justo en su sitio del logo,
 *  aparece el cuadrado azul (queda el icono de la app) y todo se abre. */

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
  leaving = true;
  const finish = () => splash.remove();

  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || typeof splash.animate !== "function";
  if (calm) {
    splash.classList.add("sp-out");
    setTimeout(finish, 450);
    return;
  }

  // Los puntos aceleran un poco y frenan en su sitio (una vuelta completa,
  // para que cada color acabe en su esquina).
  const orbit = splash.querySelector(".sp-orbit");
  const angle = orbit ? currentAngle(orbit) : 0;
  let turn = 360 - angle;
  if (turn < 120) turn += 360;
  const spin = Math.round(250 + turn * 0.9);
  settle(orbit, `rotate(${angle + turn}deg)`, { duration: spin, easing: "cubic-bezier(0.3, 0.7, 0.35, 1)" }, `rotate(${angle}deg)`);
  settle(splash.querySelector(".sp-core"), "scale(1)", { duration: 300, easing: "ease-out" });

  // El cuadrado azul aparece cuando los puntos están llegando…
  setTimeout(() => splash.classList.add("sp-done"), Math.max(0, spin - 300));
  // …y con el icono ya formado, se abre la app.
  setTimeout(() => splash.classList.add("sp-out"), spin + 250);
  setTimeout(finish, spin + 700);
}

setTimeout(hideSplash, MAX_WAIT);
