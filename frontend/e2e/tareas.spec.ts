import { expect, test, type Page } from "@playwright/test";

/** La tarjeta "Tareas" de Inicio. */
const tareas = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Tareas" }) });

async function anadir(page: Page, titulo: string) {
  const campo = tareas(page).getByPlaceholder("Añadir tarea");
  await campo.fill(titulo);
  await campo.press("Enter");
  await expect(tareas(page).getByText(titulo, { exact: true })).toBeVisible();
}

async function borrar(page: Page, titulo: string) {
  const fila = tareas(page).getByRole("listitem").filter({ hasText: titulo });
  // En el ordenador el botón aparece al pasar por encima.
  await fila.hover();
  await fila.getByRole("button", { name: "Eliminar tarea", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar" }).click();
}

/** El aviso de abajo con "Deshacer" (hay otros role=status en la página: el
 *  de la pantalla de carga y el que usa dnd-kit para los lectores de pantalla). */
const aviso = (page: Page) => page.getByRole("status").filter({ has: page.getByRole("button", { name: "Deshacer" }) });

/** Cuántos avisos ("Tarea eliminada · Deshacer") llegan a verse a la vez
 *  durante un rato, mirando en cada fotograma. */
async function maxAvisosALaVez(page: Page, ms: number) {
  return page.evaluate(
    (ms) =>
      new Promise<number>((resolve) => {
        let max = 0;
        const fin = performance.now() + ms;
        const mirar = () => {
          const avisos = [...document.querySelectorAll('[role="status"]')].filter((e) => e.textContent?.includes("Deshacer"));
          max = Math.max(max, avisos.length);
          if (performance.now() < fin) requestAnimationFrame(mirar);
          else resolve(max);
        };
        mirar();
      }),
    ms,
  );
}

/** Abre el HUB y espera a que se vaya la pantalla de carga (las estrellas),
 *  que tapa la página mientras se junta en el icono. */
async function entrar(page: Page) {
  await page.goto("/");
  await expect(tareas(page).getByPlaceholder("Añadir tarea")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#splash")).toBeHidden({ timeout: 20_000 });
}

test.beforeEach(async ({ page }) => {
  await entrar(page);
});

test("añadir, completar y deshacer una tarea", async ({ page }) => {
  const titulo = `Comprar pan ${Date.now()}`;
  await anadir(page, titulo);

  const fila = tareas(page).getByRole("listitem").filter({ hasText: titulo });
  await fila.getByRole("button", { name: "Completar tarea", exact: true }).click();
  await expect(fila).toHaveCount(0);

  await expect(aviso(page)).toContainText("completada");
  await aviso(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(tareas(page).getByText(titulo, { exact: true })).toBeVisible();
});

test("borrar pide confirmación y se puede deshacer", async ({ page }) => {
  const titulo = `Llamar al banco ${Date.now()}`;
  await anadir(page, titulo);

  const fila = tareas(page).getByRole("listitem").filter({ hasText: titulo });
  await fila.hover();
  await fila.getByRole("button", { name: "Eliminar tarea", exact: true }).click();
  // "Cancelar" no borra nada.
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
  await expect(fila).toBeVisible();

  await borrar(page, titulo);
  await expect(fila).toHaveCount(0);
  await aviso(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(tareas(page).getByText(titulo, { exact: true })).toBeVisible();
});

test("borrar dos seguidas: un solo aviso, y deshace la última", async ({ page }) => {
  const stamp = Date.now();
  const primera = `Primera ${stamp}`;
  const segunda = `Segunda ${stamp}`;
  await anadir(page, primera);
  await anadir(page, segunda);

  await borrar(page, primera);
  await expect(aviso(page)).toBeVisible();

  // Con el aviso de la primera aún en pantalla, se borra la segunda: el
  // aviso se renueva en su sitio, nunca dos a la vez (se solapaban).
  const vigilancia = maxAvisosALaVez(page, 1500);
  await borrar(page, segunda);
  expect(await vigilancia).toBe(1);

  await aviso(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(tareas(page).getByText(segunda, { exact: true })).toBeVisible();
  await expect(tareas(page).getByText(primera, { exact: true })).toHaveCount(0);
});

test("añadir una subtarea desde Inicio", async ({ page }) => {
  const titulo = `Trabajo de Redes ${Date.now()}`;
  await anadir(page, titulo);

  // Tocar el título despliega sus subtareas y la línea para añadir otra.
  await tareas(page).getByText(titulo, { exact: true }).click();
  const campo = tareas(page).getByPlaceholder("Añadir subtarea");
  await campo.fill("Buscar fuentes");
  await campo.press("Enter");
  await expect(tareas(page).getByText("Buscar fuentes", { exact: true })).toBeVisible();
  await expect(tareas(page).getByText("0 de 1 subtarea", { exact: true })).toBeVisible();

  await borrar(page, titulo);
});

// Con fecha escrita ("el lunes") pasa por la IA; sin IA se apunta tal cual.
test("una tarea con fecha escrita se apunta aunque no haya IA", async ({ page }) => {
  await anadir(page, "Llamar al dentista el lunes");
  await borrar(page, "Llamar al dentista el lunes");
});
