// Pantalla de carga «Estrellas» (la eligió Marcos en diciembre de 2026 entre
// cinco propuestas). Va en un archivo aparte, como theme.js, porque la
// política de seguridad no deja código dentro del HTML; se carga con `defer`
// antes que la app, así se mueve desde el principio.
//
// 1. Entrada: cientos de puntitos de colores aparecen esparcidos por toda la
//    pantalla, mezclados, y giran despacio alrededor del centro (como una
//    galaxia) mientras la app carga: ese bucle dura lo que haga falta.
// 2. Al acabar (hideSplash() de lib/splash.ts llama a hubSplash.finish()),
//    nunca antes de MIN_SHOWN: se juntan por colores donde van los cuatro
//    puntos y la M (con una nube azul alrededor), luego se recogen en el
//    icono, el icono se queda un momento y se abre la app.
// Sin movimiento (Reducir movimiento): solo el icono, que se ilumina despacio.
(() => {
  const el = document.getElementById("splash");
  if (!el) return;
  const cv = el.querySelector("canvas");
  const g = cv && cv.getContext && cv.getContext("2d");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || !g;
  const t0 = performance.now();
  const MIN_SHOWN = calm ? 800 : 1800; // la entrada se ve entera
  let done = false;
  let stopped = false;

  // La app ya se ve: sus animaciones de entrada (lib/motion.ts) esperan a esto.
  const open = () => {
    el.classList.add("sp-out");
    window.dispatchEvent(new Event("hub:open"));
  };
  const finish = () => {
    if (done) return;
    done = true;
    const go = () => {
      if (calm) {
        open();
        setTimeout(() => el.remove(), 600);
        return;
      }
      tween(1300, (v) => (G = v), (t) => t); // se juntan por colores…
      setTimeout(() => tween(1000, (v) => (f = v)), 1050); // …se recogen en el icono…
      setTimeout(() => {
        el.classList.add("sp-in"); // …aparece el icono…
        tween(500, (v) => (fade = 1 - v), (t) => 1 - Math.pow(1 - t, 3));
      }, 1610);
      setTimeout(open, 2460); // …y se abre la app.
      setTimeout(() => {
        stopped = true;
        el.remove();
      }, 3060);
    };
    const early = MIN_SHOWN - (performance.now() - t0);
    if (early > 0) setTimeout(go, early);
    else go();
  };
  window.hubSplash = { finish };
  if (calm) {
    el.classList.add("sp-calm");
    return;
  }

  const clamp = (v) => Math.max(0, Math.min(1, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2);
  const spring = (t) => (t >= 1 ? 1 : 1 - (1 + 8 * t) * Math.exp(-8 * t)); // muelle sin rebote
  function tween(dur, fn, ease = spring) {
    const s = performance.now();
    const step = (now) => {
      const p = clamp((now - s) / dur);
      fn(ease(p));
      if (p < 1 && !stopped) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  const dark = document.documentElement.classList.contains("dark");
  const U = 124 / 140; // del dibujo del icono (140) a su tamaño en pantalla (124 px)
  const rnd = (a, b) => a + Math.random() * (b - a);
  const sg = () => (Math.random() < 0.5 ? -1 : 1);
  const DOTS = [["#FF9F0A", 36, 36], ["#30D158", 104, 36], ["#FFD60A", 36, 104], ["#FF375F", 104, 104]];
  const BLUES = ["#40A6FF", "#0A84FF", "#0062E0", "#64D2FF"];
  const ps = [];
  const add = (n, make) => { for (let i = 0; i < n; i++) ps.push(make()); };
  // Cada punto del logo con su nube; la M (blanca o azul) en el centro; el
  // cuadrado, una nube azul que gira alrededor y al final lo rellena.
  for (const [col, x, y] of DOTS) add(42, () => ({ col, ax: (x - 70) * U, ay: (y - 70) * U, R: rnd(4, 24), w: rnd(1.1, 2.4) * sg() }));
  add(48, () => ({ col: dark ? "#fff" : "#0A84FF", ax: 0, ay: 0, R: rnd(4, 30), w: rnd(1, 2) * sg() }));
  add(130, () => ({ col: BLUES[Math.floor(Math.random() * 4)], ax: 0, ay: 0, R: rnd(108, 170), w: rnd(0.3, 0.6), ring: 1, tx: rnd(-56, 56), ty: rnd(-56, 56) }));
  // Mientras carga, cada uno va esparcido (ga, gr, gw); gd escalona su llegada al juntarse.
  for (const p of ps)
    Object.assign(p, { a: rnd(0, 6.283), sz: rnd(1.3, 3), del: rnd(0, 0.9), tw: rnd(0, 6.283), ga: rnd(0, 6.283), gr: 0.12 + 0.95 * Math.sqrt(Math.random()), gw: rnd(0.1, 0.28) * (Math.random() < 0.85 ? 1 : -1), gd: Math.random() });
  const stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), s: rnd(0.5, 1.2), tw: rnd(0, 6.283) }));

  let G = 0; // 0 → 1: de esparcidos a juntos por colores
  let f = 0; // 0 → 1: de las nubes al icono
  let fade = 1;
  let W = 0, H = 0, start = null;
  const frame = (now) => {
    if (stopped) return;
    if (start === null) start = now;
    const t = Math.max(0, now - start) / 1000;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (W !== el.clientWidth || H !== el.clientHeight) {
      W = el.clientWidth;
      H = el.clientHeight;
      cv.width = W * dpr;
      cv.height = H * dpr;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2;
    g.fillStyle = dark ? "#fff" : "#3c3c43";
    for (const s of stars) {
      g.globalAlpha = (dark ? 0.35 : 0.16) * (1 - f) * clamp(t / 0.8) * (0.6 + 0.4 * Math.sin(t * 1.5 + s.tw));
      g.beginPath();
      g.arc(s.x * W, s.y * H, s.s, 0, 6.283);
      g.fill();
    }
    const K = lerp(2.3, 1, f); // las nubes empiezan más separadas que en el icono
    for (const p of ps) {
      const ip = inOut(clamp((t - p.del) / 1.4));
      const gp = inOut(clamp(G * 1.6 - p.gd * 0.6));
      const sa = p.ga + p.gw * t;
      const sr = p.gr * (1 + 0.2 * (1 - ip)) * (1 + 0.04 * Math.sin(t * 0.9 + p.tw));
      const sx = cx + Math.cos(sa) * sr * W * 0.56, sy = cy + Math.sin(sa) * sr * H * 0.46;
      const ang = p.a + p.w * t, r = p.R * (1 + 0.15 * Math.sin(t * 1.7 + p.tw));
      let ox = Math.cos(ang) * r, oy = Math.sin(ang) * r * (p.ring ? 0.92 : 1);
      if (p.ring) { ox = lerp(ox, p.tx, f); oy = lerp(oy, p.ty, f); } else { ox *= 1 - f; oy *= 1 - f; }
      g.globalAlpha = ip * fade * (0.55 + 0.45 * Math.sin(t * 2.6 + p.tw));
      g.fillStyle = p.col;
      g.beginPath();
      g.arc(lerp(sx, cx + p.ax * K + ox, gp), lerp(sy, cy + p.ay * K + oy, gp), p.sz, 0, 6.283);
      g.fill();
    }
    g.globalAlpha = 1;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();
