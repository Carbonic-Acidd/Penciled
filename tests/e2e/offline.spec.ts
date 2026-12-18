import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

// The built app on the preview server (playwright.config.ts "offline" project): its service worker keeps the app,
// IndexedDB keeps the last data, so with no connection the calendar still opens and quick adds wait.
const DEV_USER_ID = '11111111-1111-1111-1111-111111111111';
const service = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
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
  await page.goto('/');
  await page.getByLabel('Email').fill('dev@penciled.local');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.month')).toBeVisible();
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

  // This week was never opened, but the saved month covers it.
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page).toHaveURL(/view=week/);
  await expect(page.locator('.agenda-day').first()).toBeVisible();
  await expect(page.getByText('isn’t saved on this device')).toHaveCount(0);
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.locator('.month .bar')).toHaveCount(bars);

  // The scratch pad can be read, not changed: the change couldn't be saved.
  await page.getByRole('button', { name: 'Scratch pad' }).click();
  await expect(page.getByRole('textbox', { name: 'Scratch pad' })).toHaveAttribute('readonly', '');
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('You’re offline. Editing comes back when you are.');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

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

test('the saved copy belongs to one user: sign-out clears it from the device', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('dev@penciled.local');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.month')).toBeVisible();
  await expect.poll(async () => (await saved(page)).some((k) => k.startsWith('calendar:'))).toBe(true);

  await page.getByRole('link', { name: 'Settings' }).first().click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  expect(await saved(page)).toEqual([]);
});
