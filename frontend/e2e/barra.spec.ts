import { expect, test } from "@playwright/test";

/** La barra de abajo del móvil: tocar abre una sola vez (la burbuja de cristal
 *  y el botón reciben el mismo toque) y arrastrar la burbuja abre donde se suelta. */
test("la barra de abajo: tocar, arrastrar la burbuja, Más e IA", async ({ page, isMobile }) => {
  await page.goto("/");
  await expect(page.locator("#splash")).toBeHidden({ timeout: 20_000 });
  const barra = page.getByRole("navigation", { name: "Secciones" });
  if (!isMobile) return expect(barra).toHaveCount(0);
  const boton = (name: string) => barra.getByRole("button", { name, exact: true });

  await boton("Noticias").tap();
  await expect(page).toHaveURL(/\/noticias$/);
  await expect(boton("Noticias")).toHaveAttribute("aria-current", "page");

  // Arrastrar de Noticias a Ajustes.
  const centro = async (name: string) => {
    const box = (await boton(name).boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  await page.mouse.move(...(await centro("Noticias")));
  await page.mouse.down();
  await page.mouse.move(...(await centro("Ajustes")), { steps: 12 });
  await page.mouse.up();
  await expect(page).toHaveURL(/\/ajustes$/);

  // Abrir y cerrar: si un toque contara dos veces, se quedarían como estaban.
  await boton("Más").tap();
  const menu = page.getByRole("dialog", { name: "Más secciones" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await boton("IA").tap();
  await expect(boton("IA")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#chat-input")).toBeFocused();
});
