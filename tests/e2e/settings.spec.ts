import { expect, test, type Page } from '@playwright/test';
import { atRest, DEV_USER_ID, openAddSheet, phone, proofShot, service, signIn, startClean } from './helpers';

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
const chipNames = (page: Page) => page.locator('.saved-color-name').allInnerTexts();
const removeColor = (page: Page, name: string) => page.getByRole('button', { name: `Remove ${name}` });
const holdRemove = (page: Page, name: string) => removeColor(page, name).click({ delay: 800 });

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

    await holdRemove(page, 'E2E Teal');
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

    await holdRemove(page, 'E2E Coral');
    await expect(removeColor(page, 'E2E Coral')).toHaveCount(0);
    await holdRemove(page, 'E2E Teal');
    await expect(toast).toContainText('Removed E2E Teal');
    await page.keyboard.press('Control+z');
    await expect(toast).toContainText('Removed E2E Coral');
    await expect.poll(() => colorRows('E2E Teal')).toEqual(teal);
    expect(await colorRows('E2E Coral')).toEqual([]);
    await page.keyboard.press('Control+z');
    await expect(toast).toHaveCount(0);
    await expect.poll(() => colorRows('E2E Coral')).toEqual(coral);
    expect(await chipNames(page)).toEqual(before);

    await holdRemove(page, 'E2E Coral');
    await expect(toast).toContainText('Removed E2E Coral');
    await holdRemove(page, 'E2E Teal');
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

    await holdRemove(page, 'E2E Plum');
    await expect(toast).toContainText('Removed E2E Plum');
    await holdRemove(page, 'E2E Coral');
    await expect(toast).toContainText('Removed E2E Coral');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect(removeColor(page, 'E2E Coral')).toBeVisible();
    await expect(removeColor(page, 'E2E Plum')).toBeVisible();
    await expect.poll(async () => (await colorRows('E2E Plum'))!.length + (await colorRows('E2E Coral'))!.length).toBe(2);

    await holdRemove(page, 'E2E Plum');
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
    await holdRemove(page, 'E2E Plum');
    await expect(page.getByRole('alert')).toHaveText('Couldn’t remove this color. Check your connection and try again.');
    await expect(removeColor(page, 'E2E Plum')).toBeVisible();
    await expect(page.locator('.saved-color[data-press=idle]')).toHaveCount(await page.locator('.saved-color').count());
    expect(await page.locator('.saved-color', { hasText: 'E2E Plum' }).evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await expect(page.locator('.toast')).toHaveCount(0);
    await proofShot(page, 'final-remove-failed');

    await page.unroute(colors);
    await holdRemove(page, 'E2E Plum');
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
    await holdRemove(page, 'E2E Teal');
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
    await holdRemove(page, long);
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

test('a saved color goes only when its x is held, and lifts back off a tap or a short hold', async ({ page }) => {
  try {
    await openColors(page);
    const chip = page.locator('.saved-color', { hasText: 'E2E Teal' });
    const x = removeColor(page, 'E2E Teal');
    const hint = chip.getByText('Hold to remove');
    const kept = async () => {
      await page.waitForTimeout(900);
      await expect(x).toBeVisible();
      expect(await colorRows('E2E Teal')).toHaveLength(1);
      await expect(page.locator('.toast')).toHaveCount(0);
    };

    await proofShot(page, 'hold-rest');
    await x.click();
    await expect(hint).toBeVisible();
    await proofShot(page, 'hold-tapped');
    await kept();

    await x.hover();
    await page.mouse.down();
    await page.waitForTimeout(250);
    await expect(chip).toHaveAttribute('data-press', 'holding');
    if (process.env.PROOF_DIR) await page.screenshot({ path: `${process.env.PROOF_DIR}/hold-halfway-${phone(page) ? 'phone' : 'laptop'}.png` });
    await page.mouse.up();
    await kept();

    await x.hover();
    await page.mouse.down();
    await page.mouse.move(2, 2);
    await kept();
    await page.mouse.up();

    await x.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await kept();

    const box = (await x.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40);
    const finger = await page.context().newCDPSession(page);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await expect(page.locator('.eraser-sprite')).toBeVisible();
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(x).toHaveCount(0);
    await expect(page.locator('.toast')).toContainText('Removed E2E Teal');
    await expect.poll(() => colorRows('E2E Teal')).toEqual([]);
    await expect(page.locator('.eraser-sprite, .eraser-crumb')).toHaveCount(0);

    await removeColor(page, 'E2E Coral').focus();
    await page.keyboard.down('Enter');
    await expect(removeColor(page, 'E2E Coral')).toHaveCount(0);
    await page.keyboard.up('Enter');
    await expect(removeColor(page, 'E2E Plum')).toBeFocused();

    await removeColor(page, 'E2E Plum').evaluate((el: HTMLElement) => el.click());
    await expect(removeColor(page, 'E2E Plum')).toHaveCount(0);
  } finally {
    await cleanColors();
  }
});

test('colors keep their size and stay under the finger while they slide', async ({ page }) => {
  const catchSlide = () => page.waitForFunction(() => {
    const list = document.querySelector('.saved-colors')!;
    const [slide] = list.getAnimations();
    if (!slide) return null;
    slide.pause();
    slide.currentTime = 1;
    const height = list.firstElementChild!.getBoundingClientRect().height;
    list.scrollTop = 40;
    const scrolled = list.scrollTop;
    slide.finish();
    return { grew: height - list.firstElementChild!.getBoundingClientRect().height, scrolled };
  }).then((caught) => caught.jsonValue());
  try {
    await openColors(page);
    await holdRemove(page, 'E2E Plum');
    expect(await catchSlide()).toEqual({ grew: 0, scrolled: 0 });
    await page.locator('.toast').hover();
    await atRest(page);
    await page.keyboard.press('Control+z');
    expect(await catchSlide()).toEqual({ grew: 0, scrolled: 0 });
  } finally {
    await cleanColors();
  }
});

test('holding an x acts on that color alone, by key, by touch in Safari, and while another is leaving', async ({ page }) => {
  try {
    await openColors(page);
    const wheel = page.getByRole('button', { name: 'Add a color' });
    const chip = (name: string) => page.locator('.saved-color', { hasText: name });

    await page.evaluate(() => addEventListener('mousedown', (e) => e.preventDefault(), { capture: true }));
    await holdRemove(page, 'E2E Coral');
    await page.mouse.move(2, 2);
    await expect(removeColor(page, 'E2E Teal')).toBeFocused();
    expect(await removeColor(page, 'E2E Teal').evaluate((el) => el.matches(':focus-visible'))).toBe(false);
    await expect(page.locator('.hold-hint:visible')).toHaveCount(0);

    await atRest(page);
    await removeColor(page, 'E2E Teal').hover();
    await page.mouse.down();
    await removeColor(page, 'E2E Teal').dispatchEvent('pointercancel');
    await expect(chip('E2E Teal')).toHaveAttribute('data-press', 'idle');
    await page.mouse.up();

    await page.mouse.move(2, 2);
    await removeColor(page, 'E2E Teal').evaluate((el: HTMLElement) => el.click());
    await holdRemove(page, 'E2E Plum');
    await expect(chip('E2E Teal')).toHaveCount(0);
    await expect(chip('E2E Plum')).toHaveCount(0);

    await page.route('**/rest/v1/saved_colors*', async (r) => {
      if (r.request().method() !== 'GET') return r.fulfill({ status: 204 });
      return r.fulfill({ json: [{ id: 'c0100000-0000-4000-8000-000000000001', user_id: DEV_USER_ID, name: 'E2E Last', hex: '#e11d48', created_at: '2030-01-01T12:00:00Z' }] });
    });
    for (const key of ['Enter', 'Space']) {
      await page.reload();
      await removeColor(page, 'E2E Last').focus();
      await page.keyboard.down(key);
      await expect(chip('E2E Last')).toHaveCount(0);
      await expect(wheel).toBeFocused();
      for (let i = 0; i < 3; i++) await page.keyboard.down(key);
      await page.keyboard.up(key);
      await expect(wheel).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press(key);
      await expect(wheel).toHaveAttribute('aria-expanded', 'true');
    }
  } finally {
    await cleanColors();
  }
});

test('with reduced motion a saved color still needs the hold, and goes without the eraser', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await openColors(page);
    await removeColor(page, 'E2E Teal').click();
    await page.waitForTimeout(900);
    expect(await colorRows('E2E Teal')).toHaveLength(1);
    await removeColor(page, 'E2E Teal').hover();
    await page.mouse.down();
    await page.waitForTimeout(100);
    expect(await page.locator('[data-press=holding] .loop').evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
    await expect(page.locator('.toast')).toContainText('Removed E2E Teal');
    await expect(page.locator('.eraser-sprite')).toHaveCount(0);
    await page.mouse.up();
  } finally {
    await cleanColors();
  }
});
