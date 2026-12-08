import { defineConfig, devices } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

/* Pruebas de la interfaz: un navegador automático abre el HUB y lo usa como
 * Marcos (añadir, completar, borrar, deshacer…). Cada vez se arranca un
 * backend aparte con una base de datos nueva y vacía (sin contraseña, IA,
 * iCloud ni Telegram: se lanza desde la raíz para no leer backend/.env), en
 * puertos propios para no chocar con los servidores de desarrollo.
 *
 *   npm --prefix frontend run e2e          (todas)
 *   npm --prefix frontend run e2e -- --ui  (viéndolas paso a paso)
 */

const API_PORT = 8020;
const WEB_PORT = 5193;
const CI = !!process.env.CI;
// En el portátil, el Python del entorno del backend; en GitHub, el del sistema.
const PYTHON = process.env.HUB_PYTHON ?? (process.platform === "win32" ? "backend\\.venv\\Scripts\\python" : "python");
// Nombre nuevo en cada ejecución: así nunca se reaprovechan datos de otra.
const DB = join(tmpdir(), `marcos-hub-e2e-${Date.now()}.db`).replaceAll("\\", "/");

export default defineConfig({
  testDir: "e2e",
  // Comparten la base de datos: una detrás de otra, sin pisarse.
  workers: 1,
  retries: CI ? 1 : 0,
  reporter: CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: "es-ES",
    timezoneId: "Europe/Madrid",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // En el portátil, el Edge que ya está instalado (no hace falta descargar
    // nada); en GitHub, el Chromium que instala Playwright.
    channel: CI ? undefined : "msedge",
  },
  projects: [
    { name: "escritorio", use: { viewport: { width: 1280, height: 800 } } },
    { name: "movil", use: { ...devices["Pixel 7"], channel: CI ? undefined : "msedge" } },
  ],
  webServer: [
    {
      command: `${PYTHON} -m uvicorn app.main:app --app-dir backend --port ${API_PORT}`,
      cwd: "..",
      env: { DATABASE_URL: `sqlite:///${DB}` },
      url: `http://127.0.0.1:${API_PORT}/api/auth/me`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "npm run dev",
      env: { HUB_WEB_PORT: String(WEB_PORT), HUB_API_PORT: String(API_PORT) },
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
