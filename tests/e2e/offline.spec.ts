import { expect, test, type Page } from '@playwright/test';
import { DEV_USER_ID, service, signIn, pullSheet } from './helpers';

// The built app on the preview server (playwright.config.ts "offline" project): its service worker keeps the app,
// IndexedDB keeps the last data, so with no connection the calendar still opens and quick adds wait.
const TITLE = 'E2E offline lunch';

const saved = (page: Page) => page.evaluate(() => new Promise<string[]>((resolve) => {
  const req = indexedDB.open('penciled');
  req.onsuccess = () => {
    const keys = req.result.transaction('entries').objectStore('entries').getAllKeys();
    keys.onsuccess = () => resolve(keys.result.map(String));
  };
  req.onerror = () => resolve([]);
}));
const events = async () => (await service.from('events').select('id, title').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`)).data ?? [];

test.beforeEach(async () => {
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
});
test.afterEach(async () => {
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
});

test('offline: the calendar opens from the saved copy, and a quick add waits, then goes in', async ({ page, context }) => {
  await signIn(page);
  // The first visit installs the service worker; from the next load on, it serves the app.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.locator('.due-list')).toBeVisible();
  const due = (await page.locator('.due-list').textContent())!;
  await expect(page.locator('.month .bar').first()).toBeVisible();
  const bars = await page.locator('.month .bar').count();
  await expect.poll(async () => (await saved(page)).some((k) => k.startsWith('calendar:'))).toBe(true);
  await expect.poll(async () => (await saved(page)).some((k) => k.startsWith('due-soon:'))).toBe(true);

  // No signal, and the app is opened again.
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.month')).toBeVisible();
  await expect(page.locator('.offline-tag.float')).toHaveText('Offline');
  await expect(page.locator('.due-list')).toHaveText(due);
  await expect(page.locator('.month .bar')).toHaveCount(bars);
  await expect(page.locator('.page.sketching')).toHaveCount(0);

  // This week was never opened, but the saved month covers it: opened cold (no month still on screen), it fills in.
  await page.goto('/?view=week');
  await expect(page.locator('.agenda-item').first()).toBeVisible();
  await expect(page.getByText('isn’t saved on this device')).toHaveCount(0);
  await page.goto('/?view=month');
  await expect(page.locator('.month .bar')).toHaveCount(bars);

  // The scratch pad can be read, not changed: the change couldn't be saved.
  await page.getByRole('button', { name: 'Scratch pad' }).click();
  await expect(page.getByRole('textbox', { name: 'Scratch pad' })).toHaveAttribute('readonly', '');
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('You’re offline. Editing comes back when you are.');
  await pullSheet(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await page.getByRole('link', { name: 'Calendar' }).first().click();
  await expect(page.locator('.month')).toBeVisible();

  // A quick add waits on the device, and says so.
  await page.locator('.fab').click();
  await page.getByLabel('Quick add').fill(`${TITLE} tomorrow at noon`);
  await page.getByLabel('Quick add').press('Enter');
  await expect(page.locator('.toast')).toContainText(`Waiting to add “${TITLE} tomorrow at noon”`);
  await expect(page.locator('.offline-tag.float')).toHaveText('Offline · 1 waiting');
  expect(await events()).toEqual([]);

  // Back online: it's sent, and the usual "Added" toast follows.
  await context.setOffline(false);
  await expect(page.locator('.toast')).toContainText(`Added ${TITLE}`, { timeout: 15_000 });
  await expect(page.locator('.offline-tag')).toHaveCount(0);
  expect((await events()).map((e) => e.title)).toEqual([TITLE]);
});

test.describe('without the service worker, so the route sees the request', () => {
  test.use({ serviceWorkers: 'block' });

  test('sign in: the form is there before any script, and what was typed and sent goes through', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/assets/*.js', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'commit' });
    await page.getByLabel('Email').fill('dev@penciled.local');
    await page.getByLabel('Password').fill('password123');
    await page.getByLabel('Password').press('Enter');
    await expect(page.locator('#root')).toHaveAttribute('data-submitted', '');
    await expect(page).toHaveURL(/\/$/);
    release();
    await expect(page.locator('.month')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test('a page whose script is gone after a new version reloads the app once, then says so', async ({ page }) => {
    await page.route('**/assets/pages-*.js', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await signIn(page);
    const reloaded = page.waitForEvent('load');
    await page.getByRole('link', { name: 'Classes' }).first().click();
    await reloaded;
    await expect(page.getByRole('alert')).toContainText('This page couldn’t load.');
    await expect(page).toHaveURL(/\/classes$/);
    await page.unrouteAll();
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();
  });

  test('a quick add whose answer was lost on the way goes in once when it is sent again', async ({ page, context }) => {
    await signIn(page);
    await page.route('**/api/quick-add', async (route) => {
      await route.fetch();
      await route.abort('failed');
    }, { times: 1 });
    await page.locator('.fab').click();
    await page.getByLabel('Quick add').fill(`${TITLE} tomorrow at noon`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast')).toContainText(`Waiting to add “${TITLE} tomorrow at noon”`);
    expect((await events()).map((e) => e.title)).toEqual([TITLE]);

    await context.setOffline(true);
    await context.setOffline(false);
    await expect(page.locator('.toast')).toContainText(`Added ${TITLE}`, { timeout: 15_000 });
    expect((await events()).map((e) => e.title)).toEqual([TITLE]);
  });
});

test('the saved copy belongs to one user: sign-out clears it from the device', async ({ page }) => {
  await signIn(page);
  await expect.poll(async () => (await saved(page)).some((k) => k.startsWith('calendar:'))).toBe(true);

  await page.getByRole('link', { name: 'Settings' }).first().click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  expect(await saved(page)).toEqual([]);
});
