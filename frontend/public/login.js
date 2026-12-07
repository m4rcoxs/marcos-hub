// Página de la contraseña (login.html). Al entrar vuelve a la sección de la
// que venía (?next=, que pone el portero) o a Inicio.
(() => {
  // Sin zoom con dos dedos, como en la app (Safari del iPhone no siempre respeta la etiqueta viewport).
  for (const type of ["gesturestart", "gesturechange", "gestureend"])
    document.addEventListener(type, (event) => event.preventDefault(), { passive: false });

  const form = document.querySelector("form");
  const input = form.querySelector("input");
  const button = form.querySelector("button");
  const error = document.getElementById("error");

  // Solo direcciones de esta web: nada de "//otra-web.com". Se mira la
  // dirección ya interpretada por el navegador, no el texto: "/<tab>/otra-web.com"
  // pasaba una comprobación con expresión regular y acababa fuera.
  const next = (() => {
    try {
      const url = new URL(new URLSearchParams(location.search).get("next") || "/", location.origin);
      return url.origin === location.origin ? url.pathname + url.search + url.hash : "/";
    } catch {
      return "/";
    }
  })();

  // Si ya había sesión (p. ej. se entró en otra pestaña), directo a la app.
  fetch("/api/auth/me", { credentials: "same-origin" })
    .then((r) => r.json())
    .then((me) => me.authenticated && location.replace(next))
    .catch(() => {});

  input.addEventListener("input", () => (button.disabled = !input.value));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!input.value) return;
    button.disabled = true;
    button.textContent = "Entrando…";
    error.textContent = "";
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: input.value,
          // Un iPad dice ser un Mac salvo por la pantalla táctil; la app instalada no se distingue de Safari.
          touch: navigator.maxTouchPoints > 1,
          standalone: matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
        }),
      });
      if (res.ok) {
        location.replace(next);
        return;
      }
      const body = await res.json().catch(() => ({}));
      error.textContent = typeof body.detail === "string" ? body.detail : "No se ha podido entrar.";
    } catch {
      error.textContent = "No se puede conectar con el servidor.";
    }
    button.textContent = "Entrar";
    button.disabled = !input.value;
    input.select();
  });
})();
