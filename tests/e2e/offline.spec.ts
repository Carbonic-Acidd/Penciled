import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { addDays, todayIn, weekdayOf } from '../../shared/time';
import { cleanWork, CS_ID, DEV_USER_ID, OTHER_EMAIL, OTHER_USER_ID, item, proofShot, pullSheet, service, signIn, swipeAcross, WORK } from './helpers';

// The built app on the preview server (playwright.config.ts "offline" project): its service worker keeps the app,
// IndexedDB keeps the last data, so with no connection the calendar still opens and quick adds wait.
const TITLE = 'E2E offline lunch';
const WAITING_ITEM = 'syllabus:e2e-new-version';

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
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID).eq('fingerprint', WAITING_ITEM);
  await service.from('user_secrets').update({ quick_add_token_hash: null, quick_add_token_created_at: null, quick_add_token_last_used_at: null }).eq('user_id', DEV_USER_ID);
});
test.afterEach(async () => {
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID).eq('fingerprint', WAITING_ITEM);
  await service.from('user_secrets').update({ quick_add_token_hash: null, quick_add_token_created_at: null, quick_add_token_last_used_at: null }).eq('user_id', DEV_USER_ID);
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

  const month = todayIn('America/New_York').slice(0, 7);
  await page.goto(`/events/new?date=${addDays(`${month}-14`, -weekdayOf(`${month}-13`))}&start=12:00&end=13:00`);
  await expect(page.locator('.day-ruler-line')).toHaveText('Overlaps CS 3500, 11:45am–1:25pm');
  await page.getByLabel('Date', { exact: true }).fill(addDays(todayIn('America/New_York'), 300));
  await expect(page.locator('.day-ruler.closed')).toHaveCount(1);
  page.once('dialog', (d) => void d.accept());
  await page.goto('/?view=month');
  await expect(page.locator('.month .bar')).toHaveCount(bars);

  // The scratch pad can be read, not changed: the change couldn't be saved.
  await page.getByRole('button', { name: 'Scratch pad' }).click();
  await expect(page.getByRole('textbox', { name: 'Scratch pad' })).toHaveAttribute('readonly', '');
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('You’re offline. Editing comes back when you are.');
  await pullSheet(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);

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

test.describe('marking done offline', () => {
  test.beforeEach(cleanWork);
  test.afterEach(cleanWork);

  const isDone = async (title: string) => (await service.from('coursework').select('is_completed').eq('user_id', DEV_USER_ID).eq('title', title).single().throwOnError()).data!.is_completed;
  const looks = (page: Page) => Promise.all(['essay', 'reading'].map((name) => item(page, `${WORK} ${name}`).evaluate((el) => el.outerHTML)));
  const openDay = async (page: Page) => {
    const dueAt = new Date(Date.now() + 864e5);
    dueAt.setUTCHours(17, 0, 0, 0);
    await service.from('coursework').insert([`${WORK} essay`, `${WORK} reading`].map((title) => ({
      user_id: DEV_USER_ID, class_id: CS_ID, title, kind: 'assignment', due_at: dueAt.toISOString(), is_completed: title.endsWith('reading'),
    }))).throwOnError();
    const day = `/?view=day&date=${dueAt.toISOString().slice(0, 10)}`;
    await signIn(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.goto(`/classes/${CS_ID}`);
    await expect(page.getByRole('button', { name: new RegExp(`${WORK} essay`) })).toBeVisible();
    await page.goto('/classes');
    await expect(page.locator('.notebook', { hasText: `${WORK} essay` })).toBeVisible();
    await page.goto(day.replace('view=day', 'view=month'));
    await expect(item(page, `${WORK} essay`)).toBeVisible();
    await page.goto(day);
    await expect(item(page, `${WORK} essay`)).toBeVisible();
    await page.getByRole('button', { name: 'Find' }).click();
    await page.getByRole('combobox', { name: 'Find' }).fill(WORK);
    await expect(page.getByRole('option')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    return day;
  };

  test('done and not done wait on the device, stay after the app is reopened, and save once back online', async ({ page, context }) => {
    const day = await openDay(page);
    await context.setOffline(true);
    await item(page, `${WORK} essay`).getByRole('button').click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Edit' })).toBeDisabled();
    await page.getByRole('button', { name: 'Mark done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(item(page, `${WORK} essay`)).toHaveClass(/done/);
    await swipeAcross(page, item(page, `${WORK} reading`), 0.6);
    await expect(item(page, `${WORK} reading`)).not.toHaveClass(/done|swiping/);
    await expect(page.locator('.toast')).toHaveCount(0);

    await page.goto(day);
    await expect(item(page, `${WORK} essay`)).toHaveClass(/done/);
    await expect(item(page, `${WORK} reading`)).not.toHaveClass(/done/);
    const offline = await looks(page);
    await proofShot(page, 'done-offline-day');
    await item(page, `${WORK} essay`).getByRole('button').click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Mark not done' })).toBeEnabled();
    await proofShot(page, 'done-offline-sheet');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 820 });
    const onCalendar = (name: string) => page.locator('.hg-block, .chip', { hasText: `${WORK} ${name}` });
    const dueSoon = page.getByRole('region', { name: 'Due soon' });
    for (const view of ['week', 'month']) {
      await page.goto(day.replace('view=day', `view=${view}`));
      await expect(onCalendar('essay')).toHaveClass(/done/);
      await expect(onCalendar('reading')).not.toHaveClass(/done/);
      await expect(dueSoon.getByRole('button', { name: `${WORK} reading` })).toBeVisible();
      await expect(dueSoon.getByRole('button', { name: `${WORK} essay` })).toHaveCount(0);
      await proofShot(page, `done-offline-${view}`);
    }
    for (const [action, struck] of [['Mark not done', false], ['Mark done', true]] as const) {
      await onCalendar('essay').click({ button: 'right' });
      await page.getByRole('menuitem', { name: action }).click();
      await expect(onCalendar('essay')).toHaveClass(struck ? /done/ : /^(?!.*done)/);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/classes/${CS_ID}`);
    await expect(page.getByRole('button', { name: new RegExp(`${WORK} reading`) })).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`${WORK} essay`) })).toHaveCount(0);
    await page.goto('/classes');
    await expect(page.locator('.notebook', { hasText: `${WORK} reading` })).toBeVisible();
    await expect(page.locator('.notebook', { hasText: `${WORK} essay` })).toHaveCount(0);
    await page.goto(day);
    await page.getByRole('button', { name: 'Find' }).click();
    await page.getByRole('combobox', { name: 'Find' }).fill(WORK);
    await expect(page.getByRole('option', { name: new RegExp(`${WORK} essay.*, done`) })).toBeVisible();
    await expect(page.getByRole('option', { name: new RegExp(`${WORK} reading`) })).not.toHaveClass(/done/);
    await page.keyboard.press('Escape');
    expect([await isDone(`${WORK} essay`), await isDone(`${WORK} reading`)]).toEqual([false, true]);

    await page.goto(day);
    await expect(item(page, `${WORK} essay`)).toHaveClass(/done/);
    await context.setOffline(false);
    await expect.poll(async () => [await isDone(`${WORK} essay`), await isDone(`${WORK} reading`)], { timeout: 15_000 }).toEqual([true, false]);
    await page.goto(day);
    await expect(item(page, `${WORK} essay`)).toHaveClass(/done/);
    expect(await looks(page)).toEqual(offline);
    await proofShot(page, 'done-online-day');
  });

  test('one the server refuses when back online goes back and says so', async ({ page, context }) => {
    await openDay(page);
    await context.setOffline(true);
    await swipeAcross(page, item(page, `${WORK} essay`), 0.6);
    await expect(item(page, `${WORK} essay`)).toHaveClass(/done/);
    await context.route('**/rest/v1/coursework?id=*', (r) => (r.request().method() === 'PATCH' ? r.fulfill({ status: 403, json: { code: '42501', message: 'no' }, headers: { 'access-control-allow-origin': '*' } }) : r.fallback()));
    await context.setOffline(false);
    await expect(page.locator('.toast')).toContainText(`Couldn’t mark ${WORK} essay done`, { timeout: 15_000 });
    await expect(item(page, `${WORK} essay`)).not.toHaveClass(/done/);
  });
});

test('offline: months never opened show what was saved ahead, and past that the calendar says so', async ({ page, context }) => {
  const now = new Date();
  const inMonths = (months: number, day: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth() + months, day, 17));
  const dateOf = (d: Date) => d.toISOString().slice(0, 10);
  const [soon, far] = [inMonths(2, 15), inMonths(9, 15)];
  await service.from('events').insert([
    { user_id: DEV_USER_ID, title: `${TITLE} saved ahead`, starts_at: soon.toISOString() },
    { user_id: DEV_USER_ID, title: `${TITLE} far off`, starts_at: far.toISOString() },
  ]).throwOnError();

  await signIn(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(async () => (await saved(page)).filter((k) => k.startsWith('calendar-ahead:')).length, { timeout: 20_000 }).toBe(1);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.month .bar').first()).toBeVisible();

  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  const day = page.locator(`.month-cell[data-date="${dateOf(soon)}"]`);
  await expect(day.locator('.bar').first()).toBeVisible();
  await day.click();
  await expect(page.locator('.agenda-item', { hasText: `${TITLE} saved ahead` })).toBeVisible();
  await proofShot(page, 'saved-ahead-month');
  for (const view of ['Week', 'Day']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    await expect(page.locator('.agenda-item', { hasText: `${TITLE} saved ahead` })).toBeVisible();
  }

  for (const view of ['month', 'week', 'day']) {
    await page.goto(`/?view=${view}&date=${dateOf(far)}`);
    await expect(page.locator('.not-saved')).toContainText('You’re offline');
    await expect(page.locator('.not-saved')).toContainText(dateOf(inMonths(6, 0)).slice(0, 4));
    await expect(page.locator('.not-saved').locator('a, button')).toHaveCount(0);
    await expect(page.locator('.month, .agenda-day, .page.sketching')).toHaveCount(0);
    await proofShot(page, `not-saved-${view}`);
    await page.setViewportSize({ width: 1280, height: 820 });
    await proofShot(page, `not-saved-${view}`);
    await page.setViewportSize({ width: 390, height: 844 });
  }

  await page.goto(`/?view=month&date=${dateOf(inMonths(6, 1))}`);
  await expect(page.locator('.not-saved')).toBeVisible();
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`date=${dateOf(inMonths(5, 1))}`));
  await expect(page.locator('.month')).toBeVisible();
  await expect(page.locator('.not-saved')).toHaveCount(0);
  await page.goto(`/?view=day&date=${dateOf(far)}`);

  await context.setOffline(false);
  await expect(page.locator('.agenda-item', { hasText: `${TITLE} far off` })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.not-saved')).toHaveCount(0);
});

test('offline: a change made on another page reaches the months saved ahead', async ({ page }) => {
  const now = new Date();
  const soon = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 3, 15, 17));
  const ahead = () => page.evaluate(() => new Promise<string>((resolve) => {
    const req = indexedDB.open('penciled');
    req.onsuccess = () => {
      const all = req.result.transaction('entries').objectStore('entries').getAll();
      all.onsuccess = () => resolve(JSON.stringify(all.result.filter((e) => e.key.startsWith('calendar-ahead:'))));
    };
  }));
  await page.clock.install();
  await signIn(page);
  await page.getByRole('link', { name: 'Classes' }).first().click();
  await expect(page.getByRole('heading', { name: 'Classes' })).toBeVisible();
  await page.clock.runFor(6000);
  await expect.poll(async () => (await ahead()).length).toBeGreaterThan(10);

  await service.from('events').insert({ user_id: DEV_USER_ID, title: `${TITLE} made elsewhere`, starts_at: soon.toISOString() }).throwOnError();
  await page.evaluate(() => window.dispatchEvent(new Event('penciled:data-changed')));
  await page.clock.runFor(6000);
  await page.clock.runFor(60_000);
  await expect.poll(ahead).toContain(`${TITLE} made elsewhere`);
});

test('offline: the logo shows in both themes', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => localStorage.setItem('penciled-theme', t), theme);
    await page.reload();
    await expect(page.locator('.login .logo-mark')).toHaveCSS('background-image', theme === 'dark' ? /logo-dark/ : /logo-(?!dark)/);
    const width = await page.locator('.login .logo-mark').evaluate(async (el) => {
      const img = new Image();
      img.src = getComputedStyle(el).backgroundImage.slice(5, -2);
      await img.decode();
      return img.naturalWidth;
    });
    expect(width).toBe(255);
  }
});

test.describe('without the service worker, so the route sees the request', () => {
  test.use({ serviceWorkers: 'block' });

  const expire = (page: Page, change: object = {}) => page.evaluate((c) => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!;
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), expires_at: 1, ...c }));
  }, change);
  const RENEWAL = '**/auth/v1/token?grant_type=refresh_token';

  test('the saved calendar opens while an expired session is still being renewed', async ({ page }) => {
    await signIn(page);
    await expect.poll(async () => (await saved(page)).some((k) => k.startsWith('calendar:'))).toBe(true);
    await expire(page);
    let renew = () => {};
    const held = new Promise<void>((resolve) => (renew = resolve));
    await page.route(RENEWAL, async (route) => {
      await held;
      await route.continue();
    });
    const asked = page.waitForRequest(RENEWAL);
    await page.reload({ waitUntil: 'commit' });
    await asked;
    await expect(page.locator('.month .bar').first()).toBeVisible({ timeout: 2000 });

    const renewed = page.waitForResponse(RENEWAL);
    renew();
    expect((await renewed).status()).toBe(200);
    await expect(page.locator('.month .bar').first()).toBeVisible();
  });

  test('a session ended somewhere else goes back to sign in and clears the saved copy', async ({ page }) => {
    await signIn(page);
    await expect.poll(async () => (await saved(page)).some((k) => k.startsWith('calendar:'))).toBe(true);
    await expire(page, { refresh_token: 'gone' });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect.poll(() => saved(page)).toEqual([]);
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

test('the Home Screen icons are served, but not saved on the device', async ({ page, request }) => {
  await page.goto('/');
  const manifest = await (await request.get((await page.locator('link[rel=manifest]').getAttribute('href'))!)).json();
  const icons: string[] = [(await page.locator('link[rel=apple-touch-icon]').getAttribute('href'))!, ...manifest.icons.map((i: { src: string }) => i.src)];
  expect(icons).toHaveLength(4);
  for (const icon of icons) expect((await request.get(icon)).headers()['content-type']).toBe('image/png');

  await page.evaluate(() => navigator.serviceWorker.ready);
  const kept = await page.evaluate(async () => {
    const requests = await Promise.all((await caches.keys()).map(async (name) => (await caches.open(name)).keys()));
    return requests.flat().map((r) => new URL(r.url).pathname);
  });
  expect(kept).toEqual(expect.arrayContaining(['/index.html', '/favicon.ico']));
  expect(kept.filter((path) => icons.includes(path))).toEqual([]);
});

test('a new version never reloads the app in view: it swaps in once the app is out of sight', async ({ page, baseURL }) => {
  let released = false;
  const site = createServer((req, res) => {
    const headers = { ...req.headers, 'accept-encoding': 'identity', 'if-none-match': '' };
    req.pipe(request(`${baseURL}${req.url}`, { method: req.method, headers }, (answer) => {
      delete answer.headers['content-length'];
      res.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(res, { end: false });
      answer.on('end', () => res.end(released && req.url === '/sw.js' ? '\n// next version' : ''));
    }).on('error', () => res.destroy()));
  });
  await new Promise<void>((resolve) => site.listen(0, 'localhost', resolve));
  const waiting = () => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state ?? null).catch(() => null);
  const turn = (state: 'hidden' | 'visible') => page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);

  try {
    await signIn(page);
    const session = await page.evaluate(() => Object.entries(localStorage));
    await page.goto(`http://localhost:${(site.address() as AddressInfo).port}/`);
    await page.evaluate((all) => all.forEach(([k, v]) => localStorage.setItem(k, v)), session);
    await page.reload();
    await expect(page.locator('.month .bar').first()).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);

    released = true;
    let loads = 0;
    page.on('load', () => loads++);
    await page.reload();
    await expect(page.locator('.month .bar').first()).toBeVisible();
    await expect.poll(async () => loads > 1 || (await waiting()) === 'installed', { timeout: 15_000 }).toBe(true);
    await page.waitForTimeout(1000);
    expect(loads, 'loads since the app was opened').toBe(1);
    expect(await waiting()).toBe('installed');
    await proofShot(page, 'new-version-waits');

    const leaveAndComeBack = async () => {
      await turn('hidden');
      await page.waitForTimeout(500);
      expect(await waiting()).toBe('installed');
      await turn('visible');
      expect(loads, 'loads since the app was opened').toBe(1);
    };
    await test.step('a key shown only once is still there after leaving to paste it', async () => {
      await page.getByRole('link', { name: 'Settings' }).first().click();
      await page.locator('#quick-add').getByRole('link', { name: 'Manage' }).click();
      await page.getByRole('button', { name: 'Make my key' }).click();
      const key = await page.getByLabel('Key', { exact: true }).textContent();
      await leaveAndComeBack();
      await expect(page.getByLabel('Key', { exact: true })).toHaveText(key!);
    });
    await test.step('a subscription link shown only once is still there', async () => {
      page.once('dialog', (d) => void d.accept());
      await page.getByRole('link', { name: 'Settings' }).first().click();
      await page.getByRole('button', { name: 'Create subscription link' }).click();
      await expect(page.locator('.token-issued')).toBeVisible();
      await leaveAndComeBack();
      await expect(page.locator('.token-issued')).toBeVisible();
    });
    await test.step('a flipped past-due chip and an edit in the Inbox are still there', async () => {
      await page.getByRole('link', { name: /^Inbox/ }).first().click();
      await service.from('review_items').insert({
        user_id: DEV_USER_ID, source: 'syllabus', kind: 'coursework_new', class_id: CS_ID, external_key: WAITING_ITEM, fingerprint: WAITING_ITEM,
        payload: { title: `${TITLE} essay`, kind: 'assignment', class_id: CS_ID, due_at: new Date(Date.now() - 3 * 864e5).toISOString() },
      }).throwOnError();
      const card = page.locator('.review-item').first();
      const chip = card.locator('.done-chip');
      await chip.click();
      await expect(chip).toHaveAttribute('aria-pressed', 'false');
      await leaveAndComeBack();
      await expect(chip).toHaveAttribute('aria-pressed', 'false');

      await card.getByRole('button', { name: 'Edit' }).click();
      await card.getByLabel('Title').fill(`${TITLE} essay, final`);
      await card.getByLabel('Title').blur();
      await leaveAndComeBack();
      await expect(card.getByLabel('Title')).toHaveValue(`${TITLE} essay, final`);
    });
    await test.step('a Canvas link typed but not saved is still there', async () => {
      await page.getByRole('link', { name: 'Settings' }).first().click();
      const link = page.locator('#canvas-feed');
      await link.fill('https://example.instructure.com/feeds/x.ics');
      await link.blur();
      await leaveAndComeBack();
      await expect(link).toHaveValue('https://example.instructure.com/feeds/x.ics');
      await page.getByRole('link', { name: 'Calendar' }).first().click();
      await expect(page.locator('.toast')).toHaveCount(0);
    });

    await turn('hidden');
    await expect.poll(() => loads).toBe(2);
    await expect(page.locator('.month .bar').first()).toBeVisible();
    expect(await waiting()).toBeNull();
    await proofShot(page, 'new-version-in');
  } finally {
    site.closeAllConnections();
    site.close();
  }
});
