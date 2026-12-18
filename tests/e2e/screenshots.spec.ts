import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

// Picture proof for PRs: one shot of each main screen at phone and laptop width.
// Writes to $SCREENSHOT_DIR (default screenshots/) as <project>-<screen>.png. Run alone with `npm run screenshots`;
// for before/after, run it with SCREENSHOT_DIR=screenshots/before, then again with SCREENSHOT_DIR=screenshots/after.
const DEV_USER_ID = '11111111-1111-1111-1111-111111111111';
const service = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const DIR = process.env.SCREENSHOT_DIR || 'screenshots';
// The next Monday (or today, if it is one): CS 3500 meets then in the seed.
const monday = new Date();
monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7));
const MONDAY = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;

// `full` shoots the whole page instead of the first screenful.
const SCREENS: [name: string, path: string, ready: (page: Page) => Promise<void>, full?: boolean][] = [
  ['month', '/?view=month', (p) => expect(p.locator('.month')).toBeVisible()],
  ['week', '/?view=week', (p) => expect(p).toHaveURL(/view=week/)],
  ['day', '/?view=day', (p) => expect(p).toHaveURL(/view=day/)],
  ['classes', '/classes', (p) => expect(p.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible()],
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
});
