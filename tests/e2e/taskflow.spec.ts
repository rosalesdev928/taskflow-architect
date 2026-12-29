import { randomUUID } from 'node:crypto';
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
  await page.getByLabel('Título').fill(title);
  await page.getByRole('button', { name: 'Crear tarea' }).click();
  await expect(task(page, title)).toBeVisible();
}

const task = (page: Page, title: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: title }) });

const column = (page: Page, name: string) => page.getByRole('region', { name });

test('a user manages tasks and gets a report computed by the worker', async ({ page }) => {
  await signUp(page);
  await createTask(page, 'Preparar informe');
  await createTask(page, 'Llamar al proveedor');

  await task(page, 'Preparar informe').getByRole('button', { name: 'Completar' }).click();
  await expect(column(page, 'Completadas').getByText('Preparar informe')).toBeVisible();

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

  await task(page, 'Llamar al proveedor').getByRole('button', { name: 'Eliminar' }).click();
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

  await task(page, 'Original').getByRole('button', { name: 'Editar' }).click();
  await task(otherTab, 'Original').getByRole('button', { name: 'Empezar' }).click();
  await expect(column(otherTab, 'En progreso').getByText('Original')).toBeVisible();

  const form = page.getByRole('listitem').filter({ hasText: 'Guardar cambios' });
  await form.getByLabel('Título').fill('Editada');
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(form.getByText('Esta tarea cambió desde otro lugar')).toBeVisible();
  await form.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(column(page, 'En progreso').getByText('Editada')).toBeVisible();
});

test('users do not see the tasks of others', async ({ page, browser }) => {
  await signUp(page);
  await createTask(page, 'Privada');
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signUp(otherPage);
  await expect(otherPage.getByText('No hay nada pendiente')).toBeVisible();
  await expect(task(otherPage, 'Privada')).toHaveCount(0);
  await other.close();
});
