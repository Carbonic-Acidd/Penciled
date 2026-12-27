import { expect, test, type Page } from '@playwright/test';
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

const UNDO_COLORS = [['E2E Coral', '#e11d48'], ['E2E Teal', '#0d9488'], ['E2E Plum', '#86198f']] as const;
const cleanColors = () => service.from('saved_colors').delete().eq('user_id', DEV_USER_ID).like('name', 'E2E %');
const colorRows = async (name: string) => (await service.from('saved_colors').select('*').eq('user_id', DEV_USER_ID).eq('name', name)).data;
const chipNames = (page: Page) => page.locator('.saved-color').allInnerTexts();
const removeColor = (page: Page, name: string) => page.getByRole('button', { name: `Remove ${name}` });

async function openColors(page: Page) {
  await cleanColors();
  await service.from('saved_colors').insert(UNDO_COLORS.map(([name, hex], i) => ({ user_id: DEV_USER_ID, name, hex, created_at: `2030-01-0${i + 1}T12:00:00.123456+00:00` })));
  await signIn(page);
  await page.goto('/settings');
  await expect(removeColor(page, 'E2E Plum')).toBeVisible();
}

test('a removed saved color comes back with Undo, the same row in the same place', async ({ page }) => {
  try {
    await openColors(page);
    const before = await chipNames(page);
    const [coral, teal] = [await colorRows('E2E Coral'), await colorRows('E2E Teal')];
    const toast = page.locator('.toast');
    const undo = toast.getByRole('button', { name: 'Undo' });

    await removeColor(page, 'E2E Teal').click();
    await expect(toast).toContainText('Removed E2E Teal');
    await expect(removeColor(page, 'E2E Teal')).toHaveCount(0);
    await expect(removeColor(page, 'E2E Plum')).toBeFocused();
    expect(await colorRows('E2E Teal')).toEqual([]);
    await toast.hover();
    await proofShot(page, 'final-removed');
    await undo.click();
    await expect(removeColor(page, 'E2E Teal')).toBeFocused();
    expect(await chipNames(page)).toEqual(before);
    await expect.poll(() => colorRows('E2E Teal')).toEqual(teal);
    await expect(toast).toHaveCount(0);
    await proofShot(page, 'final-restored');

    await removeColor(page, 'E2E Coral').click();
    await expect(removeColor(page, 'E2E Coral')).toHaveCount(0);
    await removeColor(page, 'E2E Teal').click();
    await expect(toast).toContainText('Removed E2E Teal');
    await page.keyboard.press('Control+z');
    await expect(toast).toContainText('Removed E2E Coral');
    await expect.poll(() => colorRows('E2E Teal')).toEqual(teal);
    expect(await colorRows('E2E Coral')).toEqual([]);
    await page.keyboard.press('Control+z');
    await expect(toast).toHaveCount(0);
    await expect.poll(() => colorRows('E2E Coral')).toEqual(coral);
    expect(await chipNames(page)).toEqual(before);

    await removeColor(page, 'E2E Coral').click();
    await expect(toast).toContainText('Removed E2E Coral');
    await removeColor(page, 'E2E Teal').click();
    await expect(toast).toContainText('Removed E2E Teal');
    await service.from('saved_colors').insert({ user_id: DEV_USER_ID, name: 'e2e teal', hex: '#000000' });
    await undo.click();
    await expect(toast).toContainText('You already have a color named e2e teal. Removed E2E Coral');
    await toast.hover();
    await proofShot(page, 'final-name-taken');
    expect(await colorRows('E2E Teal')).toEqual([]);
    await undo.click();
    await expect(removeColor(page, 'E2E Coral')).toBeVisible();
    await expect.poll(() => colorRows('E2E Coral')).toEqual(coral);

    await removeColor(page, 'E2E Plum').click();
    await expect(toast).toContainText('Removed E2E Plum');
    await removeColor(page, 'E2E Coral').click();
    await expect(toast).toContainText('Removed E2E Coral');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect(removeColor(page, 'E2E Coral')).toBeVisible();
    await expect(removeColor(page, 'E2E Plum')).toBeVisible();
    await expect.poll(async () => (await colorRows('E2E Plum'))!.length + (await colorRows('E2E Coral'))!.length).toBe(2);

    await removeColor(page, 'E2E Plum').click();
    await expect(undo).toBeVisible();
    await page.getByRole('link', { name: 'Calendar' }).first().click();
    await expect(toast).toHaveCount(0);
  } finally {
    await cleanColors();
    await service.from('saved_colors').delete().eq('user_id', DEV_USER_ID).eq('name', 'e2e teal');
  }
});

test('a saved color that fails to go or come back says so and is not lost', async ({ page }) => {
  try {
    await openColors(page);
    const plum = await colorRows('E2E Plum');
    const colors = '**/rest/v1/saved_colors*';
    const fail = (method: string) => page.route(colors, (r) => (r.request().method() === method ? r.fulfill({ status: 500, json: { message: 'boom' } }) : r.fallback()));

    await fail('DELETE');
    await removeColor(page, 'E2E Plum').click();
    await expect(page.getByRole('alert')).toHaveText('Couldn’t remove this color. Check your connection and try again.');
    await expect(removeColor(page, 'E2E Plum')).toBeVisible();
    await expect(page.locator('.saved-color.erasing')).toHaveCount(0);
    await expect(page.locator('.toast')).toHaveCount(0);
    await proofShot(page, 'final-remove-failed');

    await page.unroute(colors);
    await removeColor(page, 'E2E Plum').click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await fail('POST');
    const undo = page.locator('.toast').getByRole('button', { name: 'Undo' });
    await undo.click();
    await expect(page.locator('.toast')).toContainText('Couldn’t bring back E2E Plum. Check your connection and try again.');
    expect(await colorRows('E2E Plum')).toEqual([]);

    await page.unroute(colors);
    await page.route(colors, (r) => r.abort('internetdisconnected'));
    await undo.click();
    await expect(page.locator('.toast')).toContainText('You’re offline. Editing comes back when you are.');
    await removeColor(page, 'E2E Teal').click();
    await expect(page.getByRole('alert')).toHaveText('You’re offline. Editing comes back when you are.');
    await expect(removeColor(page, 'E2E Teal')).toBeVisible();

    await page.unroute(colors);
    await undo.click();
    await expect(removeColor(page, 'E2E Plum')).toBeVisible();
    await expect.poll(() => colorRows('E2E Plum')).toEqual(plum);
  } finally {
    await cleanColors();
  }
});

test('Undo shows the color at once, takes it back out if saving fails later, and fits beside a long name', async ({ page }) => {
  const long = 'E2E ExtracurricularsAndClubs2027Spring';
  try {
    await openColors(page);
    await service.from('saved_colors').update({ name: long }).eq('user_id', DEV_USER_ID).eq('name', 'E2E Plum');
    await page.reload();
    await page.setViewportSize({ width: 320, height: 700 });
    let answer = () => {};
    const held = new Promise<void>((done) => (answer = done));
    await page.route('**/rest/v1/saved_colors*', async (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      await held;
      await r.fulfill({ status: 500, json: { message: 'boom' } });
    });
    await removeColor(page, long).click();
    const toast = page.locator('.toast');
    const undo = toast.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    const [box, button] = [(await toast.boundingBox())!, (await undo.boundingBox())!];
    expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width);
    await undo.click();
    await expect(removeColor(page, long)).toBeVisible();
    await expect(toast).toHaveCount(0);
    answer();
    await expect(toast).toContainText(`Couldn’t bring back ${long}.`);
    await expect(removeColor(page, long)).toHaveCount(0);
    await expect(undo).toBeVisible();
  } finally {
    await cleanColors();
  }
});
