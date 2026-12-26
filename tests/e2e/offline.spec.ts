import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { DEV_USER_ID, OTHER_EMAIL, OTHER_USER_ID, pullSheet, service, signIn } from './helpers';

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

  const holdScripts = async (page: Page, files = '**/assets/*.js') => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(files, async (route) => {
      await held;
      await route.continue();
    });
    return release;
  };

  test('sign in: the form is there before any script, and what was typed and sent goes through', async ({ page }) => {
    const release = await holdScripts(page);
    await page.goto('/', { waitUntil: 'commit' });
    await page.getByLabel('Email').fill('dev@penciled.local');
    await page.getByLabel('Password').fill('password123');
    await page.getByLabel('Password').press('Enter');
    await expect(page.getByRole('button', { name: 'Signing in…' })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    release();
    await expect(page.locator('.month')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test('sign in: "Create an account" tapped before any script switches the form, and sends a new account', async ({ page }) => {
    const sent: string[] = [];
    await page.route('**/auth/v1/**', (route) => {
      if (route.request().method() === 'POST') sent.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 422, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: { code: 422, error_code: 'user_already_exists', msg: 'User already registered' } });
    });
    const release = await holdScripts(page);
    await page.goto('/', { waitUntil: 'commit' });
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.getByLabel('Email').fill('dev@penciled.local');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Creating account…' })).toBeVisible();
    release();
    await expect(page.getByRole('alert')).toContainText('User already registered');
    await expect(page.getByRole('button', { name: 'Create account', exact: true })).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveValue('dev@penciled.local');
    expect(sent).toEqual(['/auth/v1/signup']);
  });

  test('sign in: the calendar and the other pages load while the form is showing', async ({ page }) => {
    const scripts: string[] = [];
    page.on('response', (r) => scripts.push(new URL(r.url()).pathname));
    await page.goto('/');
    await expect.poll(() => scripts.join()).toMatch(/\/app-.*\/pages-/);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });

  test('opening another page directly asks for its script before any other script has run', async ({ page }) => {
    await signIn(page);
    const release = await holdScripts(page, '**/assets/index-*.js');
    const asked = page.waitForRequest(/\/assets\/pages-.*\.js/);
    await page.goto('/classes', { waitUntil: 'commit' });
    await asked;
    release();
    await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();
  });

  for (const [name, damage] of [
    ['revoked', (stored: string) => JSON.stringify({ ...JSON.parse(stored), expires_at: 1, refresh_token: 'gone' })],
    ['damaged', () => '{}'],
  ] as const) test(`a ${name} session goes back to sign in and clears the saved copy, however late the calendar's script is`, async ({ page }) => {
    await signIn(page);
    await expect.poll(async () => (await saved(page)).some((k) => k.startsWith('calendar:'))).toBe(true);
    const [key, stored] = await page.evaluate(() => Object.entries(localStorage).find(([k]) => k.endsWith('-auth-token'))!);
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, damage(stored)]);
    const release = await holdScripts(page, '**/assets/app-*.js');
    await page.reload({ waitUntil: 'commit' });
    await page.waitForResponse(/supabase-.*\.js/);
    await page.waitForTimeout(500);
    release();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect.poll(() => saved(page)).toEqual([]);
  });

  test('a page whose script is gone after a new version says so, and what was typed in quick add stays', async ({ page }) => {
    await page.route('**/assets/pages-*.js', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await signIn(page);
    await page.getByRole('link', { name: 'Classes' }).first().click();
    await expect(page.getByRole('alert')).toContainText('This page couldn’t load.');
    await page.getByRole('link', { name: 'Calendar' }).first().click();
    let loads = 0;
    page.on('load', () => loads++);
    await page.locator('.fab').click();
    await page.getByLabel('Quick add').fill('Dentist Friday at 3');
    await page.goBack();
    await expect(page.getByRole('alert')).toContainText('This page couldn’t load.');
    await page.getByRole('link', { name: 'Calendar' }).first().click();
    await page.locator('.fab').click();
    await expect(page.getByLabel('Quick add')).toHaveValue('Dentist Friday at 3');
    expect(loads).toBe(0);

    await page.unrouteAll();
    await page.goto('/classes');
    await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();
  });

  test('an email sign-in link never shows the last user’s saved calendar', async ({ page }) => {
    await signIn(page);
    await expect.poll(async () => (await saved(page)).some((k) => k.startsWith('calendar:'))).toBe(true);
    const { auth } = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    const { data } = await auth.signInWithPassword({ email: OTHER_EMAIL, password: 'password123' });
    const { access_token, refresh_token } = data.session!;
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/auth/v1/user', async (route) => {
      await held;
      await route.continue();
    });
    const asked = page.waitForRequest('**/auth/v1/user');
    await page.goto('about:blank');
    await page.goto(`/#${new URLSearchParams({ access_token, refresh_token, expires_in: '3600', token_type: 'bearer', type: 'signup' })}`);
    await asked;
    await page.waitForTimeout(1000);
    await expect(page.locator('.month')).toHaveCount(0);

    answer();
    await expect(page.locator('.month')).toBeVisible();
    expect(await page.evaluate(() => Object.entries(localStorage).find(([k]) => k.endsWith('-auth-token'))![1])).toContain(OTHER_USER_ID);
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
