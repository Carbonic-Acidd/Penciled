import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { addDays, todayIn, weekdayOf } from '../../shared/time';

// Picture proof for PRs: one shot of each main screen at phone and laptop width.
// Writes to $SCREENSHOT_DIR (default screenshots/) as <project>-<screen>.png. Run alone with `npm run screenshots`;
// for before/after, run it with SCREENSHOT_DIR=screenshots/before, then again with SCREENSHOT_DIR=screenshots/after.
const DEV_USER_ID = '11111111-1111-1111-1111-111111111111';
const service = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const DIR = process.env.SCREENSHOT_DIR || 'screenshots';
const TOAST_EVENT = 'Screenshot party';
// The next Monday in the dev user's timezone (or today, if it is one): CS 3500 meets then in the seed.
const today = todayIn('America/New_York');
const MONDAY = addDays(today, (8 - weekdayOf(today)) % 7);

// `full` shoots the whole page instead of the first screenful.
const SCREENS: [name: string, path: string, ready: (page: Page) => Promise<void>, full?: boolean][] = [
  ['month', '/?view=month', (p) => expect(p.locator('.month')).toBeVisible()],
  ['week', '/?view=week', (p) => expect(p).toHaveURL(/view=week/)],
  ['day', '/?view=day', (p) => expect(p).toHaveURL(/view=day/)],
  ['classes', '/classes', (p) => expect(p.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible()],
  // The selected semester's "…" menu, open.
  ['classes-menu', '/classes', async (p) => {
    await p.getByRole('button', { name: /options$/ }).click();
    await expect(p.locator('.menu-panel')).toBeVisible();
  }],
  ['inbox', '/review', (p) => expect(p.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible()],
  // A class's sheet, opened from the day view.
  ['class-sheet', `/?view=day&date=${MONDAY}`, async (p) => {
    await p.getByText('CS 3500 Object-Oriented Design').first().click();
    await expect(p.getByRole('dialog')).toBeVisible();
  }],
  // The event form's color wheel, with a name typed to save it as.
  ['color-wheel', '/events/new', async (p) => {
    await p.getByRole('button', { name: 'Choose a color' }).click();
    await p.getByLabel('Name to save this color as').fill('Study');
  }],
  // The toast after a quick add whose color came from the saved "Parties" color (adds an event; removed at the end).
  ['quick-add-toast', '/', async (p) => {
    if ((p.viewportSize()?.width ?? 0) < 760) await p.locator('.fab').click();
    else await p.getByRole('button', { name: /Add anything/ }).click();
    await p.getByLabel('Quick add').fill(`${TOAST_EVENT} friday 9pm`);
    await p.getByLabel('Quick add').press('Enter');
    await p.locator('.toast').getByRole('button', { name: 'Undo' }).hover(); // holds the toast
  }],
  ['settings', '/settings', (p) => expect(p.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()],
  // The "Other apps" rows, scrolled into view on a phone.
  ['settings-apps', '/settings', (p) => p.locator('#quick-add').scrollIntoViewIfNeeded()],
  ['shortcut', '/settings/shortcut', (p) => expect(p.getByRole('heading', { level: 1, name: 'Quick add from your iPhone' })).toBeVisible(), true],
  // Right after making a key (resets the dev user's quick-add key).
  ['shortcut-key', '/settings/shortcut', async (p) => {
    await p.getByRole('button', { name: /^Make (my|a new) key$/ }).click();
    await expect(p.getByLabel('Key', { exact: true })).toBeVisible();
  }, true],
];

test.afterAll(async () => {
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TOAST_EVENT}%`);
});

test('screenshots of the main screens', async ({ page }, info) => {
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  page.on('dialog', (d) => void d.accept());
  await page.goto('/');
  await page.getByLabel('Email').fill('dev@penciled.local');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.month')).toBeVisible();

  for (const [name, path, ready, full] of SCREENS) {
    await test.step(name, async () => {
      await page.goto(path);
      await ready(page);
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `${DIR}/${info.project.name}-${name}.png`, animations: 'disabled', fullPage: full, style: full ? '.tabbar { visibility: hidden; }' : undefined }); // the fixed tab bar would land mid-page
    });
  }

  // No signal: the built app (the preview server; the dev server's service worker saves nothing) was opened once,
  // then it's opened again offline.
  await test.step('month offline', async () => {
    const app = `http://localhost:${(Number(process.env.E2E_PORT) || 5174) + 1}`;
    await page.goto(`${app}/?view=month`);
    await page.getByLabel('Email').fill('dev@penciled.local');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.locator('.month')).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload(); // now the service worker serves the page
    await expect(page.locator('.month')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.context().setOffline(true);
    // Without an offline copy the reload fails or the calendar never fills; the shot shows whatever is left.
    await page.reload().catch(() => {});
    await page.locator('.month').waitFor({ timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${DIR}/${info.project.name}-month-offline.png`, animations: 'disabled' });
    await page.context().setOffline(false);
  });
});
