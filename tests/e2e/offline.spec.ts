import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { CS_ID, DEV_USER_ID, OTHER_EMAIL, OTHER_USER_ID, proofShot, pullSheet, service, signIn } from './helpers';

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

test('offline: a waiting quick add can be fixed, and another removed, before they go in', async ({ page, context }) => {
  await signIn(page);
  await expect(page.locator('.month .bar').first()).toBeVisible();
  await context.setOffline(true);
  await expect(page.locator('.offline-tag.float')).toHaveText('Offline');
  await expect(page.locator('.offline-tag button')).toHaveCount(0);
  const add = async (sentence: string) => {
    await page.locator('.fab').click();
    await page.getByLabel('Quick add').fill(sentence);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast')).toContainText(`Waiting to add “${sentence}”`);
  };
  await add(`${TITLE} tomorrow at noon`);
  await add(`${TITLE} party tomorrow at 6pm with everyone from the lab, bring the poster, the charger and the snacks for the whole evening`);

  const tag = page.locator('.offline-tag.float').getByRole('button', { name: 'Offline · 2 waiting' });
  await tag.click();
  const sheet = page.getByRole('dialog', { name: 'Waiting to add' });
  const rows = sheet.getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(`${TITLE} tomorrow at noon`);
  await expect(rows.first()).toContainText(/Typed \d+(:\d+)?[ap]m/);
  await proofShot(page, 'waiting-two');

  await sheet.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(tag).toBeFocused();
  await tag.click();

  await rows.first().getByRole('button', { name: /^Edit/ }).click();
  const field = sheet.getByLabel('Quick add', { exact: true });
  await field.fill('never mind');
  await field.press('Escape');
  await expect(rows.first()).toContainText(`${TITLE} tomorrow at noon`);
  await rows.first().getByRole('button', { name: /^Edit/ }).click();
  await field.fill(`${TITLE} moved tomorrow at 3pm`);
  await proofShot(page, 'waiting-editing');
  await expect(page.locator('.waiting-row.waiting').first()).toHaveCSS('border-top-style', 'dashed');
  await field.press('Enter');
  await expect(rows.first()).toContainText(`${TITLE} moved tomorrow at 3pm`);
  await expect(rows.first().getByRole('button', { name: /^Edit/ })).toBeFocused();

  await rows.nth(1).getByRole('button', { name: /^Remove/ }).click();
  await rows.nth(1).getByRole('button', { name: /^Undo/ }).click();
  await expect(rows.nth(1)).toContainText('Typed');
  await rows.nth(1).getByRole('button', { name: /^Remove/ }).click();
  await expect(sheet.getByRole('status')).toContainText('1 quick add waiting.');
  await proofShot(page, 'waiting-removed');
  await page.setViewportSize({ width: 1280, height: 820 });
  await proofShot(page, 'waiting-removed');
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  await proofShot(page, 'waiting-removed-dark');
  await page.setViewportSize({ width: 390, height: 844 });
  await proofShot(page, 'waiting-removed-dark');
  expect(await events()).toEqual([]);

  await rows.first().getByRole('button', { name: /^Edit/ }).click();
  await context.setOffline(false);
  await expect(page.locator('.offline-tag')).toHaveCount(0);
  await field.fill(`${TITLE} moved tomorrow at 4pm`);
  expect(await events()).toEqual([]);
  await field.press('Enter');
  await expect(sheet).toContainText('Nothing is waiting now.');
  await expect.poll(async () => (await events()).map((e) => e.title)).toEqual([`${TITLE} moved`]);
  const { data } = await service.from('events').select('starts_at').eq('user_id', DEV_USER_ID).eq('title', `${TITLE} moved`).single().throwOnError();
  expect(new Date(data!.starts_at).toLocaleTimeString('en-US', { timeZone: 'America/New_York' })).toBe('4:00:00 PM');
  await sheet.press('Escape');
  await expect(page.locator('.toast')).toContainText(`Added ${TITLE} moved`);
});

test('offline: switching, clearing or leaving an edit loses no waiting add and no focus', async ({ page, context }) => {
  await signIn(page);
  await expect(page.locator('.month .bar').first()).toBeVisible();
  await page.getByRole('link', { name: 'Classes' }).filter({ visible: true }).click();
  await page.getByRole('link', { name: 'Calendar' }).filter({ visible: true }).click();
  await context.setOffline(true);
  await expect(page.locator('.offline-tag.float')).toHaveText('Offline');
  for (const name of ['one', 'two', 'three']) {
    await page.locator('.fab').click();
    await page.getByLabel('Quick add').fill(`${TITLE} ${name} tomorrow at noon`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast')).toContainText(`${name} tomorrow`);
  }
  const tag = page.locator('.offline-tag.float').getByRole('button');
  await expect(tag).toHaveText('Offline · 3 waiting');
  await tag.click();
  const sheet = page.getByRole('dialog', { name: 'Waiting to add' });
  const rows = sheet.getByRole('listitem');
  const field = sheet.getByLabel('Quick add', { exact: true });
  const edit = (n: number) => rows.nth(n).getByRole('button', { name: /^Edit/ });

  await edit(1).click();
  await field.fill(`${TITLE} two fixed tomorrow at noon`);
  await edit(2).click();
  await expect(rows.nth(1)).toContainText('two fixed');
  await expect(field).toHaveValue(`${TITLE} three tomorrow at noon`);
  await expect(field).toBeFocused();

  await field.fill('');
  await edit(0).click();
  await expect(rows.nth(2)).toContainText(`${TITLE} three tomorrow at noon`);
  await field.press('Escape');

  await rows.nth(2).getByRole('button', { name: /^Remove/ }).click();
  const undo = rows.nth(2).getByRole('button', { name: /^Undo/ });
  await expect(undo).toBeFocused();
  await undo.click();
  await expect(edit(2)).toBeFocused();

  await edit(0).click();
  await field.fill(`${TITLE} one fixed tomorrow at noon`);
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await context.setOffline(false);
  await expect.poll(async () => (await events()).map((e) => e.title).sort()).toEqual([`${TITLE} one fixed`, `${TITLE} three`, `${TITLE} two fixed`]);
});

test('leaving an edit while another tab is sending still saves the new words', async ({ page, context }) => {
  await signIn(page);
  await expect(page.locator('.month .bar').first()).toBeVisible();
  await page.getByRole('link', { name: 'Classes' }).filter({ visible: true }).click();
  await page.getByRole('link', { name: 'Calendar' }).filter({ visible: true }).click();
  await context.setOffline(true);
  await expect(page.locator('.offline-tag.float')).toHaveText('Offline');
  await page.locator('.fab').click();
  await page.getByLabel('Quick add').fill(`${TITLE} tomorrow at noon`);
  await page.getByLabel('Quick add').press('Enter');
  const otherTab = await context.newPage();
  await context.setOffline(false);
  await otherTab.goto('/favicon.ico');
  await context.setOffline(true);
  await otherTab.evaluate(() => new Promise<void>((held) => {
    void navigator.locks.request('penciled-outbox', () => new Promise<void>((resolve) => {
      window.addEventListener('blur', () => resolve(), { once: true });
      held();
    }));
  }));
  await page.locator('.offline-tag.float').getByRole('button').click();
  const sheet = page.getByRole('dialog', { name: 'Waiting to add' });
  await sheet.getByRole('button', { name: /^Edit/ }).click();
  await sheet.getByLabel('Quick add', { exact: true }).fill(`${TITLE} fixed tomorrow at noon`);
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await context.setOffline(false);
  await otherTab.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect.poll(async () => (await events()).map((e) => e.title)).toEqual([`${TITLE} fixed`]);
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

  test('fixing a waiting add that had gone in after all replaces it', async ({ page, context }) => {
    await signIn(page);
    await page.route('**/api/quick-add', async (route) => {
      await route.fetch();
      await route.abort('failed');
    }, { times: 1 });
    await page.locator('.fab').click();
    await page.getByLabel('Quick add').fill(`${TITLE} tomorrow at noon`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast')).toContainText('Waiting to add');
    expect((await events()).map((e) => e.title)).toEqual([TITLE]);
    await context.setOffline(true);

    await page.locator('.offline-tag.float').getByRole('button').click();
    const sheet = page.getByRole('dialog', { name: 'Waiting to add' });
    await sheet.getByRole('button', { name: /^Edit/ }).click();
    await sheet.getByLabel('Quick add', { exact: true }).fill(`${TITLE} fixed tomorrow at 3pm`);
    await sheet.getByLabel('Quick add', { exact: true }).press('Enter');
    await expect(sheet.getByRole('listitem')).toHaveCount(1);
    await context.setOffline(false);
    await expect.poll(async () => (await events()).map((e) => e.title)).toEqual([`${TITLE} fixed`]);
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
