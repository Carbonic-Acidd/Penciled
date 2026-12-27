import { expect, test } from '@playwright/test';
import { DEV_USER_ID, openAddSheet, proofShot, service, signIn, startClean } from './helpers';

test.beforeEach(startClean);

test('Canvas card: Sync in the corner, the saved link opens to change it, course names stay clear of the select', async ({ page }) => {
  const COURSE = { canvas_course_id: 990101, name: 'ENGW1111FirstYearWritingSEC04.202730', user_id: DEV_USER_ID };
  await service.from('canvas_courses').delete().eq('user_id', DEV_USER_ID).eq('canvas_course_id', COURSE.canvas_course_id);
  await service.from('canvas_courses').insert(COURSE);
  try {
    await signIn(page);
    await page.goto('/settings');
    const card = page.locator('#canvas');
    const head = card.locator('.card-head');
    // Not connected (sample data here): Sync now and when it last checked sit in the header; three steps; the field.
    await expect(card.getByText('Not connected', { exact: true })).toBeVisible();
    await expect(head.getByRole('button', { name: 'Sync now' })).toBeVisible();
    await expect(head).toContainText(/Checked /);
    await expect(card.locator('.canvas-steps > li')).toHaveText([/open Calendar/, /choose Calendar Feed and copy the link/, /Paste it here/]);
    await expect(card.getByRole('button', { name: 'Connect' })).toBeDisabled();
    await card.getByLabel('Calendar Feed link').fill('https://example.instructure.com/feeds/calendars/user_abc.ics');
    await expect(card.getByRole('button', { name: 'Connect' })).toBeEnabled();

    // Connected (a real link needs Canvas, so the status call is faked).
    await page.route('**/api/canvas-feed', (r) => r.request().method() === 'GET'
      ? r.fulfill({ json: { connected: true, usingFixtures: false, hint: 'example.instructure.com/feeds/calendars/…c123.ics' } })
      : r.fallback());
    await page.reload();
    await expect(card.getByText('Connected', { exact: true })).toBeVisible();
    await expect(head.getByRole('button', { name: 'Sync now' })).toBeVisible();
    await expect(card.locator('.canvas-steps, .pref-row')).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Replace' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Disconnect Canvas' })).toHaveCount(0);
    // The saved link is the box itself: tapping it opens the field, with Cancel and Disconnect Canvas under it.
    const saved = card.getByRole('button', { name: 'Change Calendar Feed link' });
    await expect(saved).toContainText('example.instructure.com/feeds/calendars/…c123.ics');
    await saved.click();
    await expect(card.getByLabel('New Calendar Feed link')).toBeFocused();
    await expect(card.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await expect(card.getByRole('button', { name: 'Disconnect Canvas' })).toBeVisible();
    await card.getByRole('button', { name: 'Cancel' }).click();
    await expect(saved).toBeFocused();
    await expect(card.getByRole('button', { name: 'Disconnect Canvas' })).toHaveCount(0);

    // Courses: no explanation paragraph, and a long one-word course name never runs under its select.
    await card.locator('.course-matches summary').click();
    await expect(card.getByText(/Match each Canvas course/)).toHaveCount(0);
    const row = card.locator('.course-match').filter({ hasText: COURSE.name });
    const name = (await row.locator('.course-name').boundingBox())!;
    const select = (await row.getByRole('combobox').boundingBox())!;
    const overlaps = name.x < select.x + select.width && select.x < name.x + name.width && name.y < select.y + select.height && select.y < name.y + name.height;
    expect(overlaps).toBe(false);
    expect(await row.locator('.course-name').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  } finally {
    await service.from('canvas_courses').delete().eq('user_id', DEV_USER_ID).eq('canvas_course_id', COURSE.canvas_course_id);
  }
});

test('light and dark: light by default, the choice follows the account', async ({ page }) => {
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
  try {
    await signIn(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await openAddSheet(page);
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Class' })).toHaveCount(0); // classes are added on Classes
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await page.getByRole('link', { name: 'Settings' }).first().click();
    await page.getByRole('group', { name: 'Appearance' }).getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(async () => (await service.from('profiles').select('theme').eq('user_id', DEV_USER_ID).single()).data?.theme).toBe('dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  } finally {
    await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
  }
});

test.describe('appearance set to Auto', () => {
  test.use({ serviceWorkers: 'block' });

  test('follows the device live and before first paint, and Light and Dark still win', async ({ page }) => {
    const stored = async () => (await service.from('profiles').select('theme').eq('user_id', DEV_USER_ID).single()).data?.theme;
    const html = page.locator('html');
    const bar = page.locator('meta[name="theme-color"]');
    const shows = async (theme: 'light' | 'dark') => {
      await expect(html).toHaveAttribute('data-theme', theme);
      await expect(bar).toHaveAttribute('content', theme === 'dark' ? '#252523' : '#FCF8EC');
    };
    await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
    try {
      await page.emulateMedia({ colorScheme: 'dark' });
      await signIn(page);
      await shows('light');
      await page.goto('/settings');
      const appearance = page.getByRole('group', { name: 'Appearance' });
      const auto = appearance.getByRole('button', { name: 'Auto, match this device' });
      await auto.click();
      await expect(auto).toHaveAttribute('aria-pressed', 'true');
      await shows('dark');
      await expect.poll(stored).toBe('auto');
      await proofShot(page, 'auto-dark-device');
      await page.emulateMedia({ colorScheme: 'light' });
      await shows('light');
      await expect(auto).toHaveAttribute('aria-pressed', 'true');
      await proofShot(page, 'auto-light-device');
      const size = page.viewportSize()!;
      await page.setViewportSize({ width: 320, height: size.height });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const card = page.locator('.setting-card', { has: appearance });
      expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth - 8)).toBe(true);
      await proofShot(page, 'auto-narrow');
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: 'dark' });
      await shows('dark');

      await page.route('**/*.js', (r) => r.abort());
      await page.reload();
      await shows('dark');
      await page.unroute('**/*.js');
      await page.reload();
      await expect(auto).toHaveAttribute('aria-pressed', 'true');
      await shows('dark');

      await appearance.getByRole('button', { name: 'Light' }).click();
      await shows('light');
      await expect.poll(stored).toBe('light');
      await page.emulateMedia({ colorScheme: 'light' });
      await appearance.getByRole('button', { name: 'Dark' }).click();
      await shows('dark');
      await expect.poll(stored).toBe('dark');

      await auto.click();
      await expect.poll(stored).toBe('auto');
      await page.emulateMedia({ colorScheme: 'dark' });
      await shows('dark');
      await page.getByRole('button', { name: 'Sign out' }).click();
      await shows('light');
      expect(await page.evaluate(() => localStorage.getItem('penciled-theme'))).toBe('light');
    } finally {
      await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
    }
  });
});
