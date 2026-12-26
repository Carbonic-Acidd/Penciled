import { expect, test } from '@playwright/test';
import { DEV_USER_ID, openAddSheet, phone, proofShot, service, signIn, startClean } from './helpers';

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

test('switching the theme shades the page dark and erases it back to light, at once with reduced motion', async ({ page, context }) => {
  const root = page.locator('html');
  const pick = (name: 'Light' | 'Dark') => page.getByRole('group', { name: 'Appearance' }).getByRole('button', { name }).click();
  const played = () => page.evaluate(() => (window as unknown as { played: string[] }).played);
  await page.addInitScript(() => {
    const names: string[] = [];
    Object.assign(window, { played: names });
    document.addEventListener('animationstart', (e) => e.pseudoElement === '::view-transition-new(root)' && names.push(e.animationName), true);
  });
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
  try {
    await signIn(page);
    await page.goto('/settings');
    await pick('Light');
    await pick('Dark');
    await expect.poll(played).toEqual(['shade-in']);
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await expect(root).not.toHaveAttribute('data-shading');
    await proofShot(page, 'theme-dark');
    await pick('Light');
    await expect.poll(played).toEqual(['shade-in', 'erase-in']);
    await expect(root).toHaveAttribute('data-theme', 'light');
    await expect(root).not.toHaveAttribute('data-shading');

    await pick('Dark');
    await pick('Light');
    await pick('Dark');
    await expect(root).not.toHaveAttribute('data-shading');
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await expect.poll(async () => (await service.from('profiles').select('theme').eq('user_id', DEV_USER_ID).single()).data?.theme).toBe('dark');

    await page.getByRole('group', { name: 'Appearance' }).evaluate((group) => {
      const [light, dark] = ['Light', 'Dark'].map((name) => [...group.querySelectorAll('button')].find((b) => b.textContent?.includes(name))!);
      light.click();
      dark.click();
    });
    await expect(root).not.toHaveAttribute('data-shading');
    await expect(root).toHaveAttribute('data-theme', 'dark');

    const spot = async (name: 'Light' | 'Dark') => {
      const box = (await page.getByRole('group', { name: 'Appearance' }).getByRole('button', { name }).boundingBox())!;
      return [box.x + box.width / 2, box.y + box.height / 2] as const;
    };
    if (phone(page)) {
      const [light, dark] = [await spot('Light'), await spot('Dark')];
      await page.touchscreen.tap(...light);
      await expect(root).toHaveAttribute('data-theme', 'light');
      await expect(root).toHaveAttribute('data-shading', 'light');
      await page.touchscreen.tap(...dark);
      await expect(root).toHaveAttribute('data-theme', 'dark');
      await expect(root).not.toHaveAttribute('data-shading');
    }

    await context.setOffline(true);
    const online = await played();
    await pick('Light');
    await expect(page.getByRole('alert')).toContainText('offline');
    expect(await played()).toEqual(online);
    await context.setOffline(false);
    await page.reload();
    await expect(root).toHaveAttribute('data-theme', 'dark');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    const before = await played();
    await pick('Light');
    await expect(root).toHaveAttribute('data-theme', 'light');
    expect(await played()).toEqual(before);
  } finally {
    await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
  }
});
