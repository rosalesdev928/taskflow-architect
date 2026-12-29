import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const PASSWORD = 'correct-horse-battery';

test.beforeEach(async ({ page }) => {
  // The browser reports blocked content and uncaught exceptions only here.
  page.on('pageerror', (error) => expect.soft(error.message, 'uncaught exception').toBe(''));
  page.on('console', (message) => {
    expect.soft(message.text()).not.toContain('Content Security Policy');
  });
});

async function logIn(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function signUp(page: Page): Promise<string> {
  const email = `${randomUUID()}@example.com`;
  await page.goto('/');
  await page.getByRole('button', { name: 'Crea una' }).click();
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Tus tareas' })).toBeVisible();
  return email;
}

async function createTask(page: Page, title: string): Promise<void> {
  await page.getByLabel('Agregar una tarea pendiente').fill(title);
  await page.getByLabel('Agregar una tarea pendiente').press('Enter');
  await expect(task(page, title)).toBeVisible();
}

const task = (page: Page, title: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: title }) });

const open = (page: Page, title: string) =>
  page.getByRole('button', { name: title, exact: true }).click();

const column = (page: Page, name: string) => page.getByRole('region', { name });

test('a user manages tasks and gets a report computed by the worker', async ({ page }) => {
  await signUp(page);
  await createTask(page, 'Preparar informe');
  await createTask(page, 'Llamar al proveedor');

  await task(page, 'Preparar informe')
    .getByRole('button', { name: /^Completar/ })
    .click();
  await expect(
    column(page, 'Completadas').getByRole('heading', { name: 'Preparar informe' }),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Resumen' }).click();
  // Reports may miss the last seconds, so ask again until the numbers arrive.
  const report = page.getByRole('region', { name: 'Reporte de avance' });
  const metric = report.getByRole('definition');
  await expect(async () => {
    await report.getByRole('button', { name: /Generar/ }).click();
    await expect(report.getByText('Generado:')).toBeVisible({ timeout: 5_000 });
    await expect(metric.nth(0)).toHaveText('1', { timeout: 500 });
    await expect(metric.nth(1)).toHaveText('1', { timeout: 500 });
  }).toPass({ timeout: 20_000 });
  await expect(metric.nth(2)).toHaveText(/segundo|minuto/);
  await page.reload();
  await expect(report.getByText('50 % completado')).toBeVisible();

  await page.getByRole('link', { name: 'Tablero' }).click();
  await open(page, 'Llamar al proveedor');
  await page.getByRole('button', { name: 'Eliminar' }).click();
  await page.getByRole('button', { name: 'Sí, eliminar' }).click();
  await expect(task(page, 'Llamar al proveedor')).toHaveCount(0);
});

test('the session survives a reload and ends in every tab on logout', async ({ page, context }) => {
  const email = await signUp(page);
  await createTask(page, 'Sigue aquí');
  await page.reload();
  await expect(task(page, 'Sigue aquí')).toBeVisible();

  const otherTab = await context.newPage();
  await otherTab.goto('/');
  await expect(task(otherTab, 'Sigue aquí')).toBeVisible();

  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('heading', { name: 'Inicia sesión' })).toBeVisible();
  await expect(otherTab.getByRole('heading', { name: 'Inicia sesión' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Inicia sesión' })).toBeVisible();

  await logIn(page, email, 'wrong-password-123');
  await expect(page.getByText('El correo o la contraseña no coinciden.')).toBeVisible();
  await logIn(page, email);
  await expect(task(page, 'Sigue aquí')).toBeVisible();
});

test('an edit made on an old version is not saved silently', async ({ page, context }) => {
  await signUp(page);
  await createTask(page, 'Original');
  const otherTab = await context.newPage();
  await otherTab.goto('/');

  await open(page, 'Original');
  await task(otherTab, 'Original')
    .getByRole('button', { name: /^Empezar/ })
    .click();
  await expect(
    column(otherTab, 'En progreso').getByRole('heading', { name: 'Original' }),
  ).toBeVisible();

  const form = page.getByRole('dialog', { name: 'Editar tarea' });
  await form.getByLabel('Título').fill('Editada');
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(form.getByText('Esta tarea cambió desde otro lugar')).toBeVisible();
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(column(page, 'En progreso').getByRole('heading', { name: 'Editada' })).toBeVisible();
});

test('users do not see the tasks of others', async ({ page, browser }) => {
  await signUp(page);
  await createTask(page, 'Privada');
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signUp(otherPage);
  await expect(otherPage.getByText('Nada pendiente')).toBeVisible();
  await expect(task(otherPage, 'Privada')).toHaveCount(0);
  await other.close();
});

test('a task is planned in the dialog and found by its label', async ({ page }) => {
  await signUp(page);
  await createTask(page, 'Otra tarea');
  await page.getByRole('button', { name: 'Nueva tarea' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nueva tarea' });
  await dialog.getByLabel('Título').fill('Publicar la web');
  await dialog.getByLabel('Prioridad').selectOption('high');
  await dialog.getByLabel('Fecha límite').fill('2020-01-15');
  await dialog.getByLabel('Etiquetas').fill('diseño');
  await dialog.getByRole('button', { name: 'Crear tarea' }).click();

  const card = task(page, 'Publicar la web');
  await expect(card.getByText('Alta')).toBeVisible();
  await expect(card.getByText(/^Venció el 15/)).toBeVisible();
  await page.getByLabel('Buscar tareas').fill('DISEÑO');
  await expect(task(page, 'Otra tarea')).toHaveCount(0);
  await expect(card).toBeVisible();
});

test('a task is dragged to another column', async ({ page, isMobile }) => {
  test.skip(isMobile, 'on a phone the columns are stacked and the card has buttons');
  await signUp(page);
  await createTask(page, 'Arrastrada');
  const card = await task(page, 'Arrastrada').boundingBox();
  const target = await column(page, 'En progreso').boundingBox();
  if (!card || !target) throw new Error('The board is not visible');

  await page.mouse.move(card.x + card.width / 2, card.y + 10);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + 200, { steps: 10 });
  await page.mouse.up();

  await expect(
    column(page, 'En progreso').getByRole('heading', { name: 'Arrastrada' }),
  ).toBeVisible();
  await page.reload();
  await expect(
    column(page, 'En progreso').getByRole('heading', { name: 'Arrastrada' }),
  ).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the screens are accessible in the ${colorScheme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const check = async (screen: string) => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      const summary = violations.map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.html)}`);
      expect.soft(summary, screen).toEqual([]);
    };
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Inicia sesión' })).toBeVisible();
    await check('login');
    await signUp(page);
    await createTask(page, 'Pendiente');
    await createTask(page, 'Terminada');
    await task(page, 'Terminada')
      .getByRole('button', { name: /^Completar/ })
      .click();
    await expect(
      column(page, 'Completadas').getByRole('heading', { name: 'Terminada' }),
    ).toBeVisible();
    await check('board');
    await open(page, 'Pendiente');
    await page.getByLabel('Etiquetas').fill('diseño');
    await page.getByLabel('Etiquetas').press('Enter');
    await check('dialog');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await page.getByRole('link', { name: 'Lista' }).click();
    await expect(task(page, 'Terminada')).toBeVisible();
    await check('list');
    await page.getByRole('link', { name: 'Resumen' }).click();
    await expect(page.getByRole('heading', { name: /^Completadas en/ })).toBeVisible();
    await check('overview');
  });
}
