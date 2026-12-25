import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, MATH_ID, phone, proofShot, service, signIn } from './helpers';

const NY = 'America/New_York';
const LONG = 'Guest lecture on how glaciers shaped the coast of Maine';
const TITLES = ['Morning swim', 'Breakfast with Sam', 'Advising', 'Problem set 7', 'Study group', LONG];

const clean = async () => {
  await service.from('events').delete().eq('user_id', DEV_USER_ID).in('title', TITLES);
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).in('title', TITLES);
};

const line = (page: Page) => page.locator('.agenda-now');
const rowBeside = (page: Page, side: 'above' | 'below') =>
  line(page).evaluate((el, s) => (s === 'above' ? el.previousElementSibling : el.nextElementSibling)?.textContent ?? '', side);

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
}

async function swipeDone(page: Page, title: string) {
  const row = page.locator('.agenda-item', { hasText: title });
  await row.scrollIntoViewIfNeeded();
  const box = (await row.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const y = box.y + box.height / 2;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  await touch('touchStart', box.x + 60);
  for (let i = 1; i <= 6; i++) await touch('touchMove', box.x + 60 + i * 20);
  await touch('touchEnd');
  await cdp.detach();
}

test.beforeEach(async () => {
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  await clean();
});
test.afterEach(clean);

test('now line: today’s list shows where you are and how long until what’s next', async ({ page }) => {
  const today = todayIn(NY);
  const at = (time: string) => zonedToUtc(today, time, NY);
  const event = (title: string, time: string, minutes: number, location: string | null = null) => ({ user_id: DEV_USER_ID, title, starts_at: at(time).toISOString(), duration_minutes: minutes, repeat: 'once', location });
  await service.from('events').insert([
    event('Morning swim', '07:00', 45, 'Marino Center'),
    event('Breakfast with Sam', '08:00', 60),
    event('Advising', '08:45', 30, 'Ell Hall'),
    event('Study group', '10:25', 60),
  ]).throwOnError();
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: MATH_ID, kind: 'assignment', title: 'Problem set 7', due_at: at('10:20').toISOString(), source: 'manual' }).throwOnError();
  await page.clock.install({ time: at('08:20') });
  await signIn(page);

  if (!phone(page)) {
    await page.goto(`/?view=day&date=${today}`);
    await expect(page.locator('.hg-now')).toHaveCount(1);
    await expect(line(page)).toHaveCount(0);
    return;
  }

  await expect(line(page)).toHaveCount(1);
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
  await expect(line(page)).toHaveText('Now. Next up in 25 min');
  expect(await rowBeside(page, 'above')).toContain('Breakfast');
  expect(await rowBeside(page, 'below')).toContain('Advising');
  await expect(page.locator('.agenda-day.is-today .agenda-now')).toHaveCount(1);
  expect(await line(page).evaluate((el) => !!el.closest('[aria-live], [role=status]'))).toBe(false);

  await page.locator('.agenda').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await proofShot(page, 'now-month');
  await setTheme(page, 'dark');
  await proofShot(page, 'now-month-dark');
  await setTheme(page, 'light');

  await page.clock.fastForward(5 * 60_000);
  await expect(line(page)).toContainText('in 20 min');

  await page.goto(`/?view=day&date=${today}`);
  await expect(line(page)).toContainText('in 20 min');
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
  await proofShot(page, 'now-day');

  await page.clock.fastForward(20 * 60_000);
  await expect(line(page)).toHaveText('Now. Next up due in 1 hr 35 min');
  expect(await rowBeside(page, 'above')).toContain('Advising');
  expect(await rowBeside(page, 'below')).toContain('Problem set 7');
  await proofShot(page, 'now-day-due');

  await swipeDone(page, 'Problem set 7');
  await expect(page.locator('.agenda-item.done', { hasText: 'Problem set 7' })).toBeVisible();
  await expect(line(page)).toHaveText('Now. Next up Study group in 1 hr 40 min');
  expect(await rowBeside(page, 'below')).toContain('Problem set 7');
  await proofShot(page, 'now-day-skips-done');
  await setTheme(page, 'dark');
  await proofShot(page, 'now-day-dark');
  await setTheme(page, 'light');

  await page.goto(`/?view=day&date=${addDays(today, 1)}`);
  await expect(page.locator('.day-view')).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  await page.goto(`/?view=day&date=${today}`);
  await expect(page.locator('.agenda-item', { hasText: 'Breakfast' })).toBeVisible();
  await page.clock.fastForward(at('23:59').getTime() + 30_000 - at('08:45').getTime());
  await expect(line(page)).toHaveCount(0);
});

test('now line: catches up when the app comes back, and fits the week list between phone and laptop', async ({ page }) => {
  test.skip(phone(page), 'one width is enough: it sets its own');
  const today = todayIn(NY);
  const at = (time: string) => zonedToUtc(today, time, NY);
  const event = (title: string, time: string, minutes: number, is_completed = false) => ({ user_id: DEV_USER_ID, title, starts_at: at(time).toISOString(), duration_minutes: minutes, repeat: 'once', is_completed });
  await service.from('events').insert([event('Morning swim', '07:00', 45), event('Advising', '08:30', 30, true), event(LONG, '09:10', 30)]).throwOnError();
  await page.setViewportSize({ width: 900, height: 820 });
  await page.clock.install({ time: at('08:00') });
  await signIn(page);
  await page.goto(`/?view=week&date=${today}`);
  await expect(line(page)).toHaveText(`Now. Next up ${LONG} in 1 hr 10 min`);
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
  await proofShot(page, 'now-week-tablet');

  await page.setViewportSize({ width: 390, height: 844 });
  const box = (await line(page).boundingBox())!;
  expect(box.height).toBeLessThan(30);
  await expect(line(page).getByText('in 1 hr 10 min')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await proofShot(page, 'now-week-done-next');

  await page.clock.setSystemTime(at('08:20'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(line(page)).toContainText('in 50 min');
});
