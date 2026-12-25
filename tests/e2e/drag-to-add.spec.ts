import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, phone, proofShot, service, signIn } from './helpers';

const NY = 'America/New_York';
const TITLE = 'Pottery night with Ana';
const clean = () => service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
const saved = async (title = TITLE) =>
  (await service.from('events').select('starts_at, duration_minutes, repeat').eq('user_id', DEV_USER_ID).eq('title', title)).data;

const ghost = (page: Page) => page.locator('.hg-pencil');
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });

async function openGrid(page: Page, view: 'week' | 'day', date: string, fromHour: number) {
  await page.goto(`/?view=${view}&date=${date}`);
  await expect(page.locator('.hg-col')).toHaveCount(view === 'week' ? 7 : 1);
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
  await page.locator('.hg').evaluate((el, hour) => (el.scrollTop = hour * 64), fromHour);
}

async function at(page: Page, hour: number, col = 0) {
  const box = (await page.locator('.hg-col').nth(col).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + hour * 64 };
}

async function press(page: Page, from: number, to: number, col = 0) {
  const start = await at(page, from, col);
  const end = await at(page, to, col);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= 25; i++) {
    await page.mouse.move(start.x, start.y + ((end.y - start.y) * i) / 25);
    await page.waitForTimeout(16);
  }
}

const nextWeek = addDays(todayIn(NY), 7 - weekdayOf(todayIn(NY)));

test.beforeEach(async ({ page }) => {
  test.skip(phone(page), 'the hour grid is the laptop week and day view');
  await clean();
  await signIn(page);
});
test.afterEach(async () => {
  await clean();
});

test('dragging over empty hours pencils in an event and opens its form filled in', async ({ page }) => {
  const wednesday = addDays(nextWeek, 3);
  await openGrid(page, 'week', nextWeek, 10);

  await press(page, 17, 18.25, 3);
  await expect(ghost(page)).toHaveText('5–6:15pm');
  await expect(page.locator('.hg-col').nth(3).locator('.hg-pencil')).toHaveCount(1);
  await proofShot(page, 'drag-to-add-light');
  const elsewhere = await at(page, 18.5, 5);
  await page.mouse.move(elsewhere.x, elsewhere.y);
  await expect(page.locator('.hg-col').nth(3).locator('.hg-pencil')).toHaveText('5–6:30pm');
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('');
  await page.mouse.up();

  await expect(page.getByRole('heading', { name: 'New event' })).toBeVisible();
  await expect(field(page, 'Title')).toBeFocused();
  await expect(field(page, 'Date')).toHaveValue(wednesday);
  await expect(field(page, 'Start')).toHaveValue('17:00');
  await expect(field(page, 'End')).toHaveValue('18:30');
  await field(page, 'Title').pressSequentially(TITLE, { delay: 30 });
  await proofShot(page, 'drag-to-add-form');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await expect(page).toHaveURL(`/?view=week&date=${wednesday}`);
  await expect(page.locator('.hg-block', { hasText: TITLE })).toBeInViewport();
  expect(await page.locator('.hg').evaluate((el) => el.scrollTop)).toBe(10 * 64);
  await proofShot(page, 'drag-to-add-saved');
  expect(await saved()).toEqual([{ starts_at: zonedToUtc(wednesday, '17:00', NY).toISOString().replace('.000Z', '+00:00'), duration_minutes: 90, repeat: 'once' }]);
});

test('the block being drawn fits its time, short or long, in light and dark', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 820 });
  await openGrid(page, 'week', nextWeek, 10);
  const fits = () => ghost(page).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el.querySelector('.hg-time')!);
    const [text, box] = [range.getBoundingClientRect(), el.getBoundingClientRect()];
    return text.right <= box.right - 2 && (el.matches('.tiny') || text.bottom <= box.bottom);
  });
  await press(page, 12.5, 12.7, 2);
  await expect(ghost(page)).toHaveText('12:30–12:45pm');
  expect(await fits()).toBe(true);
  await proofShot(page, 'drag-to-add-short');
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await press(page, 11.75, 12.25, 2);
  await expect(ghost(page)).toHaveText('11:45am–12:15pm');
  expect(await fits()).toBe(true);
  await proofShot(page, 'drag-to-add-half-hour');
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  await press(page, 10.75, 12.25, 6);
  await expect(ghost(page)).toHaveText('10:45am–12:15pm');
  expect(await fits()).toBe(true);
  await proofShot(page, 'drag-to-add-narrow-dark');
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await page.setViewportSize({ width: 1280, height: 820 });
  await press(page, 17, 18.25, 3);
  await expect(ghost(page)).toHaveText('5–6:15pm');
  await proofShot(page, 'drag-to-add-dark');
});

test('dragging up works, and Cancel comes back to the same day', async ({ page }) => {
  await openGrid(page, 'day', '2031-03-05', 9);
  await press(page, 14, 12.75);
  await expect(ghost(page)).toHaveText('12:45–2pm');
  await page.mouse.up();
  await expect(field(page, 'Date')).toHaveValue('2031-03-05');
  await expect(field(page, 'Start')).toHaveValue('12:45');
  await expect(field(page, 'End')).toHaveValue('14:00');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL('/?view=day&date=2031-03-05');
  await expect.poll(() => page.locator('.hg').evaluate((el) => el.scrollTop)).toBe(9 * 64);
});

test('a drag to the bottom of the day ends at midnight', async ({ page }) => {
  await openGrid(page, 'day', '2031-03-05', 24);
  await press(page, 22.5, 25);
  await expect(ghost(page)).toHaveText('10:30pm–12am');
  await proofShot(page, 'drag-to-add-midnight');
  await page.mouse.up();
  await expect(field(page, 'End date')).toHaveValue('2031-03-06');
  await expect(field(page, 'End')).toHaveValue('00:00');
  await field(page, 'Title').fill(TITLE);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL('/?view=day&date=2031-03-05');
  await expect(page.locator('.hg-block', { hasText: TITLE })).toHaveCount(1);
  expect(await saved()).toEqual([{ starts_at: '2031-03-06T03:30:00+00:00', duration_minutes: 90, repeat: 'once' }]);
});

test('on the day the clocks change, the form gets the hours that were drawn', async ({ page }) => {
  await openGrid(page, 'day', '2031-03-09', 0);
  await press(page, 1, 4);
  await page.mouse.up();
  await expect(field(page, 'Start')).toHaveValue('01:00');
  await expect(field(page, 'End')).toHaveValue('04:00');
  await field(page, 'Title').fill(TITLE);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL('/?view=day&date=2031-03-09');
  expect(await saved()).toEqual([{ starts_at: '2031-03-09T06:00:00+00:00', duration_minutes: 120, repeat: 'once' }]);
});

test('a click, a nudge, a right click, Escape and a drag back to the start add nothing', async ({ page }) => {
  await openGrid(page, 'day', '2031-03-05', 9);
  const here = page.url();
  const from = await at(page, 13);
  await page.mouse.click(from.x, from.y);
  await page.mouse.dblclick(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 5, { steps: 4 });
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();

  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(from.x, from.y + 100, { steps: 4 });
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up({ button: 'right' });

  await press(page, 13, 15);
  await expect(ghost(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.move(from.x, from.y + 200, { steps: 4 });
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();

  await press(page, 13, 15);
  await page.mouse.move(from.x, from.y + 2, { steps: 4 });
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(page).toHaveURL(here);
  await expect(page.locator('.hg')).toBeVisible();
});

test('pressing an item never pencils in a new one', async ({ page }) => {
  const day = '2031-03-05';
  const row = (title: string, time: string, repeat: 'once' | 'weekly') => ({
    user_id: DEV_USER_ID, title, starts_at: zonedToUtc(day, time, NY).toISOString(), duration_minutes: 60, repeat, weekdays: repeat === 'weekly' ? [weekdayOf(day)] : [], source: 'manual' as const,
  });
  await service.from('events').insert([row(`${TITLE} once`, '10:00', 'once'), row(`${TITLE} weekly`, '13:00', 'weekly')]);
  await openGrid(page, 'day', day, 9);
  const here = page.url();

  await expect(page.locator('.hg-block', { hasText: `${TITLE} weekly` })).toBeVisible();
  await press(page, 13.5, 15.5);
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(page).toHaveURL(here);

  await press(page, 10.5, 11.5);
  await expect(page.locator('.hg-ghost')).toHaveCount(1);
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('.toast', { hasText: 'Moved' })).toContainText('Moved to Wed 11am');
  await expect.poll(async () => (await saved(`${TITLE} once`))?.[0].starts_at).toBe('2031-03-05T16:00:00+00:00');
  await expect(page).toHaveURL(here);
});

test('offline, a drag says so instead of opening a form that can’t save', async ({ page, context }) => {
  await openGrid(page, 'day', '2031-03-05', 9);
  await context.setOffline(true);
  await press(page, 13, 15);
  await page.mouse.up();
  await expect(page.locator('.toast', { hasText: 'You’re offline' })).toBeVisible();
  await expect(page.locator('.hg')).toBeVisible();
});

test.describe('on a touch laptop', () => {
  test.use({ hasTouch: true });

  test('a finger scrolls the grid and never pencils anything in', async ({ page }) => {
    await openGrid(page, 'day', '2031-03-05', 9);
    const here = page.url();
    const { x, y } = await at(page, 16);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 20 }] });
    await expect(ghost(page)).toHaveCount(0);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => page.locator('.hg').evaluate((el) => el.scrollTop)).toBeGreaterThan(9 * 64 + 100);
    await expect(page).toHaveURL(here);
  });
});
