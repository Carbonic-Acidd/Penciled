import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

// Picture proof for PRs: one shot of each main screen at phone and laptop width.
// Writes to $SCREENSHOT_DIR (default screenshots/) as <project>-<screen>.png. Run alone with `npm run screenshots`;
// for before/after, run it with SCREENSHOT_DIR=screenshots/before, then again with SCREENSHOT_DIR=screenshots/after.
const DEV_USER_ID = '11111111-1111-1111-1111-111111111111';
const service = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const DIR = process.env.SCREENSHOT_DIR || 'screenshots';

const SCREENS: [name: string, path: string, ready: (page: Page) => Promise<void>][] = [
  ['month', '/?view=month', (p) => expect(p.locator('.month')).toBeVisible()],
  ['week', '/?view=week', (p) => expect(p).toHaveURL(/view=week/)],
  ['day', '/?view=day', (p) => expect(p).toHaveURL(/view=day/)],
  ['classes', '/classes', (p) => expect(p.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible()],
  ['inbox', '/review', (p) => expect(p.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible()],
  ['settings', '/settings', (p) => expect(p.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()],
];

test('screenshots of the main screens', async ({ page }, info) => {
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  await page.goto('/');
  await page.getByLabel('Email').fill('dev@penciled.local');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.month')).toBeVisible();

  for (const [name, path, ready] of SCREENS) {
    await test.step(name, async () => {
      await page.goto(path);
      await ready(page);
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `${DIR}/${info.project.name}-${name}.png`, animations: 'disabled' });
    });
  }
});
