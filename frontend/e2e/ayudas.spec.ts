import { expect, test, type Page } from "@playwright/test";

const aviso = (page: Page) => page.getByRole("status").filter({ has: page.getByRole("button", { name: "Deshacer" }) });

/** Apuntar una ayuda a mano, marcarla como "No me toca" (pasa a las
 *  ocultas) y, en el ordenador, borrarla y deshacerlo. */
test("apuntar una ayuda, ocultarla y borrarla con deshacer", async ({ page, isMobile }) => {
  const nombre = `Ayuda de prueba ${Date.now()}`;
  await page.goto("/ayudas");
  await expect(page.locator("#splash")).toBeHidden({ timeout: 20_000 });
  // La lista inicial ya está (la de la UMA, el Ministerio, el transporte…).
  await expect(page.getByRole("button", { name: /Beca de alojamiento de la UMA/ })).toBeVisible();

  await page.getByRole("textbox", { name: "Nombre de la ayuda" }).fill(nombre);
  await page.getByRole("button", { name: "Añadir", exact: true }).click();
  const fila = page.getByRole("listitem").filter({ hasText: nombre });
  await expect(fila).toContainText("Me interesa");

  await fila.getByRole("button", { name: new RegExp(nombre) }).click();
  await fila.getByRole("button", { name: "No me toca" }).click();
  await expect(fila).toHaveCount(0);
  await page.getByRole("button", { name: /No me tocan/ }).click();
  await expect(fila).toBeVisible();

  if (isMobile) return; // en el móvil se borra deslizando
  await fila.getByRole("button", { name: new RegExp(nombre) }).click();
  await fila.getByRole("button", { name: `Eliminar ${nombre}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
  await expect(fila).toHaveCount(0);
  await aviso(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(fila).toBeVisible();
});
