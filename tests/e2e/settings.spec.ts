import { expect, test } from '@playwright/test';
import { DEV_USER_ID, NY, openAddSheet, phone, proofShot, service, signIn, startClean } from './helpers';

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

test('time zone: found by city or common name, stored as its IANA id, focus back on the row', async ({ page }) => {
  const setZone = (timezone: string) => service.from('profiles').update({ timezone }).eq('user_id', DEV_USER_ID);
  const stored = async () => (await service.from('profiles').select('timezone').eq('user_id', DEV_USER_ID).single()).data?.timezone;
  await setZone(NY);
  try {
    await signIn(page);
    await page.goto('/settings');
    const row = page.getByRole('button', { name: /^Time zone/ });
    await expect(row).toContainText(/New York\s*Eastern Time, \d{1,2}(:\d\d)?[ap]m/);
    await proofShot(page, 'final-rest');

    const sheet = page.getByRole('dialog', { name: 'Time zone' });
    const search = sheet.getByRole('combobox', { name: 'Search time zones' });
    const options = sheet.getByRole('option');
    const open = async () => {
      if (phone(page)) await row.click();
      else {
        await row.focus();
        await page.keyboard.press('Enter');
      }
      await expect(search).toBeFocused();
    };

    let saves = 0;
    page.on('request', (r) => void (r.method() === 'PATCH' && r.url().includes('/profiles') && saves++));
    await open();
    await proofShot(page, 'final-open');
    await search.fill('new_york');
    if (phone(page)) {
      await search.press('Enter');
      await expect(search).not.toBeFocused();
      await expect(sheet).toBeVisible();
      await options.first().click();
    } else await search.press('Enter');
    await expect(sheet).toHaveCount(0);
    await expect(row).toBeFocused();
    expect(saves).toBe(0);

    await open();
    await search.fill('zzzz');
    await expect(sheet.getByRole('status')).toHaveText('Nothing matches “zzzz”. Try a big city near you.');
    await expect(options).toHaveCount(0);
    await proofShot(page, 'final-no-match');
    await search.press('Escape');
    await expect(row).toBeFocused();

    await open();
    await search.fill('boston');
    await expect(options.first()).toContainText(/New York.*Eastern Time, includes Boston/);
    await proofShot(page, 'final-alias');
    await search.fill('pacific');
    await expect(options.first()).toContainText(/Los Angeles.*Pacific Time.*\d[ap]m/);
    await proofShot(page, 'final-search');
    if (phone(page)) await options.first().click();
    else {
      await search.press('ArrowDown');
      await search.press('ArrowUp');
      await search.press('Enter');
    }
    await expect(sheet).toHaveCount(0);
    await expect(row).toContainText(/Los Angeles\s*Pacific Time/);
    await expect(row).toBeFocused();
    await expect.poll(stored).toBe('America/Los_Angeles');
    await proofShot(page, 'final-picked');
  } finally {
    await setZone(NY);
  }
});
