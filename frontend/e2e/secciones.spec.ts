import { expect, test } from "@playwright/test";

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
    page.on("console", (m) => m.type() === "error" && errores.push(m.text()));

    await page.goto(ruta);
    await expect(page).toHaveTitle(new RegExp(`^${titulo}`));
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("#splash")).toBeHidden({ timeout: 20_000 });
    await expect(page.getByText("Algo no ha cargado bien")).toHaveCount(0);
    expect(errores).toEqual([]);
  });
}
