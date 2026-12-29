import { expect, test, type ConsoleMessage } from "@playwright/test";

/** Cada sección se abre por su dirección, con su nombre en la pestaña y su
 *  título grande (algunas dicen otra cosa: "Lo más importante", el gasto…),
 *  y sin romper nada (ni la pantalla de "Algo no ha cargado bien" ni errores en la consola). */
const SECCIONES: [ruta: string, titulo: string][] = [
  ["/escolar", "Escolar"],
  ["/notas", "Notas"],
  ["/tareas", "Centro de tareas"],
  ["/tablero", "Tablero"],
  ["/suscripciones", "Suscripciones"],
  ["/noticias", "Noticias"],
  ["/proyectos", "Proyectos"],
  ["/habitos", "Hábitos"],
  ["/ayudas", "Ayudas"],
  ["/ajustes", "Ajustes"],
];

for (const [ruta, titulo] of SECCIONES) {
  test(`${titulo} se abre sin errores`, async ({ page }) => {
    const errores: string[] = [];
    page.on("pageerror", (e) => errores.push(e.message));
    // Fotos de periódicos que no dejan leerlas a otra web: el cristal de la
    // barra del móvil lo intenta y, si no puede, solo desenfoca.
    const fotoAjena = (m: ConsoleMessage) =>
      /^Access to image at .* blocked by CORS policy/.test(m.text()) ||
      (/ERR_FAILED/.test(m.text()) && !m.location().url.startsWith("http://localhost"));
    page.on("console", (m) => m.type() === "error" && !fotoAjena(m) && errores.push(m.text()));

    await page.goto(ruta);
    await expect(page).toHaveTitle(new RegExp(`^${titulo}`));
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("#splash")).toBeHidden({ timeout: 20_000 });
    await expect(page.getByText("Algo no ha cargado bien")).toHaveCount(0);
    expect(errores).toEqual([]);
  });
}

// En el móvil, la franja de la campana tapaba el ↻ y no hacía nada al tocarlo.
test("el botón de actualizar Noticias se puede pulsar", async ({ page }) => {
  await page.goto("/noticias");
  await expect(page.locator("#splash")).toBeHidden({ timeout: 20_000 });
  // trial: comprueba que el toque le llega al botón sin pedir noticias de verdad.
  await page.getByRole("button", { name: /Actualizar noticias|No quedan/ }).click({ trial: true, timeout: 10_000 });
});
