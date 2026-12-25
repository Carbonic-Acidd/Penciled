import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, phone, proofShot, service, signIn } from './helpers';

const NY = 'America/New_York';
const today = todayIn(NY);
const tomorrow = addDays(today, 1);
const TITLES = ['Morning swim', 'Breakfast with Sam', 'Advising', 'Study group'];

const at = (time: string, date = today) => zonedToUtc(date, time, NY);
const event = (title: string, time: string, minutes: number, date = today) => ({ user_id: DEV_USER_ID, title, starts_at: at(time, date).toISOString(), duration_minutes: minutes, repeat: 'once' });
const clean = () => service.from('events').delete().eq('user_id', DEV_USER_ID).in('title', TITLES).throwOnError();

const line = (page: Page) => page.locator('.agenda-now');
const rowBeside = (page: Page, side: 'above' | 'below') =>
  line(page).evaluate((el, s) => (s === 'above' ? el.previousElementSibling : el.nextElementSibling)?.textContent ?? '', side);

async function openList(page: Page, view: 'day' | 'week' | 'month', date = today) {
  await page.goto(`/?view=${view}&date=${date}`);
  await expect(page.locator('.agenda-item, .hg-block, .chip', { hasText: date === today ? 'Breakfast' : 'Study group' }).first()).toBeVisible();
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
}

test.beforeEach(async () => {
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  await clean();
  await service.from('events').insert([
    event('Morning swim', '07:00', 45),
    event('Breakfast with Sam', '08:00', 60),
    event('Advising', '08:45', 30),
    event('Morning swim', '07:00', 45, tomorrow),
    event('Study group', '10:25', 60, tomorrow),
  ]).throwOnError();
});
test.afterEach(clean);

test('now line: marks now in today’s day view on a phone, with no countdown', async ({ page }) => {
  test.skip(!phone(page), 'phones only');
  await page.clock.install({ time: at('08:20') });
  await signIn(page);
  await openList(page, 'day');

  await expect(line(page)).toHaveCount(1);
  await expect(line(page)).toHaveText('Now');
  expect(await rowBeside(page, 'above')).toContain('Breakfast');
  expect(await rowBeside(page, 'below')).toContain('Advising');
  const [drawn, row] = await Promise.all([line(page).boundingBox(), page.locator('.agenda-item').first().boundingBox()]);
  expect(drawn!.x + drawn!.width).toBeCloseTo(row!.x + row!.width, 0);
  await proofShot(page, 'now-day');
  await setTheme(page, 'dark');
  await proofShot(page, 'now-day-dark');
  await setTheme(page, 'light');

  await page.clock.fastForward(25 * 60_000);
  await expect.poll(() => rowBeside(page, 'above')).toContain('Advising');
  await proofShot(page, 'now-day-moved');

  await page.clock.setSystemTime(at('23:59'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => rowBeside(page, 'below')).toBe('');
  await expect(line(page)).toHaveCount(1);
  await proofShot(page, 'now-day-end');
});

test('now line: stays out of other days, other views and wider screens', async ({ page }) => {
  await page.clock.install({ time: at('08:20') });
  await signIn(page);
  await openList(page, 'day', tomorrow);
  await expect(line(page)).toHaveCount(0);
  await openList(page, 'week');
  await expect(line(page)).toHaveCount(0);
  await proofShot(page, 'now-week');
  await openList(page, 'month');
  await expect(line(page)).toHaveCount(0);
  await proofShot(page, 'now-month');
  if (phone(page)) return;

  await openList(page, 'day');
  await expect(page.locator('.hg-now')).toHaveCount(1);
  await expect(line(page)).toHaveCount(0);
  await proofShot(page, 'now-day');
  await page.setViewportSize({ width: 900, height: 820 });
  await expect(page.locator('.day-view .agenda-item', { hasText: 'Breakfast' })).toBeVisible();
  await expect(line(page)).toHaveCount(0);
});

test('now line: needs at least two things today', async ({ page }) => {
  test.skip(!phone(page), 'phones only');
  await page.clock.install({ time: at('07:30') });
  await page.route('**/rest/v1/{classes,coursework}?*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/events?*', async (route) => {
    const response = await route.fetch();
    const events: { title: string }[] = await response.json();
    await route.fulfill({ response, json: events.filter((e) => e.title === 'Breakfast with Sam') });
  });
  await signIn(page);
  await openList(page, 'day');
  await expect(page.locator('.agenda-item')).toHaveCount(1);
  await expect(line(page)).toHaveCount(0);
  await proofShot(page, 'now-day-one-event');
});
