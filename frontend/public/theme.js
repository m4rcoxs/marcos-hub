// Tema claro/oscuro y color de la app antes de pintar, para que no parpadee.
// Va en un archivo aparte (no dentro del HTML) porque la política de
// seguridad de la web (Content-Security-Policy en vercel.json) no deja
// ejecutar código escrito dentro de la página. Lo usan index.html y login.html.
try {
  const t = localStorage.getItem("hub-theme") || "system";
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  for (const m of document.querySelectorAll('meta[name="theme-color"]'))
    m.setAttribute("content", dark ? "#000000" : "#f2f2f7");
  const prefs = JSON.parse(localStorage.getItem("hub-preferences") || "null");
  if (prefs && typeof prefs.accent === "string" && prefs.accent !== "blue")
    document.documentElement.dataset.accent = prefs.accent;
} catch {}
