import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { CS_ID, DEV_USER_ID, item, phone, proofShot, service, signIn } from './helpers';

const NY = 'America/New_York';
const today = todayIn(NY);
const tomorrow = addDays(today, 1);
const TITLES = ['Early advising', 'Morning seminar', 'Late breakfast'];

const at = (time: string, date = today) => zonedToUtc(date, time, NY);
const event = (title: string, time: string, minutes: number, date = today) => ({
  user_id: DEV_USER_ID, title, starts_at: at(time, date).toISOString(), duration_minutes: minutes, repeat: 'once',
});
const EXAM = 'Dawn exam';
const clean = () => Promise.all([
  service.from('events').delete().eq('user_id', DEV_USER_ID).in('title', TITLES).throwOnError(),
  service.from('coursework').delete().eq('user_id', DEV_USER_ID).eq('title', EXAM).throwOnError(),
]);

const highlighted = (page: Page) => page.locator('.agenda-item.is-now');
const gap = (page: Page) => page.locator('.now-gap');
const beside = (page: Page, side: 'previousElementSibling' | 'nextElementSibling') => gap(page).evaluate((el, s) => el[s]?.textContent ?? '', side);

async function open(page: Page, view: 'day' | 'week' | 'month', date = today) {
  await page.goto(`/?view=${view}&date=${date}`);
  await expect(page.locator('.agenda-item, .hg-block, .chip', { hasText: 'Morning seminar' }).first()).toBeVisible();
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
}
async function signInAt(page: Page, time: string) {
  await signIn(page);
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!;
    const session = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...session, expires_at: session.expires_at + 86_400 }));
  });
  await page.clock.setFixedTime(at(time));
}
async function setClock(page: Page, time: string) {
  await page.clock.setFixedTime(at(time));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}

test.beforeEach(async () => {
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  await clean();
  await service.from('events').insert([
    event('Early advising', '07:00', 30),
    event('Morning seminar', '08:00', 60),
    event('Late breakfast', '09:30', 30),
    event('Morning seminar', '08:00', 60, tomorrow),
  ]).throwOnError();
});
test.afterEach(clean);

test('now: a phone highlights what is on, and the gap between things', async ({ page }) => {
  test.skip(!phone(page), 'the laptop has its own test');
  await signInAt(page, '08:20');

  await open(page, 'day');
  await expect(highlighted(page)).toHaveCount(1);
  await expect(highlighted(page)).toContainText('Morning seminar');
  await expect(highlighted(page)).not.toContainText('8:20');
  await expect(gap(page)).toHaveCount(0);
  await proofShot(page, 'now-day');

  await setClock(page, '09:10');
  await expect(highlighted(page)).toHaveCount(0);
  await expect(gap(page)).toHaveText('Now, 9:10am');
  await expect(gap(page).locator(':not(.sr-only)')).toHaveCount(0);
  expect(await beside(page, 'previousElementSibling')).toContain('Morning seminar');
  expect(await beside(page, 'nextElementSibling')).toContain('Late breakfast');
  await proofShot(page, 'now-day-gap');

  await setClock(page, '06:00');
  await expect(gap(page)).toHaveText('Now, 6am');
  expect(await beside(page, 'nextElementSibling')).toContain('Early advising');
  await setClock(page, '08:20');
  await expect(highlighted(page)).toContainText('Morning seminar');
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  await proofShot(page, 'now-day-dark');

  await open(page, 'week');
  await expect(highlighted(page)).toHaveCount(1);
  await expect(page.locator('.agenda-day.is-today .is-now')).toContainText('Morning seminar');
  await proofShot(page, 'now-week');

  await open(page, 'day', tomorrow);
  await expect(highlighted(page)).toHaveCount(0);
  await expect(gap(page)).toHaveCount(0);
});

test('now: a phone month highlights the list, never the calendar above it', async ({ page }) => {
  test.skip(!phone(page), 'the laptop month shows nothing');
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'exam', title: EXAM, due_at: at('06:00').toISOString(), duration_minutes: 45 }).throwOnError();
  await signInAt(page, '08:20');
  await open(page, 'month');
  const cell = page.locator('.month-cell.today');
  const running = await cell.innerHTML();
  await expect(highlighted(page)).toHaveCount(1);
  await expect(highlighted(page)).toContainText('Morning seminar');
  await proofShot(page, 'now-month');
  await highlighted(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await proofShot(page, 'now-month-list');

  await setClock(page, '09:10');
  await expect(gap(page)).toHaveCount(1);
  expect(await cell.innerHTML()).toBe(running);

  await setClock(page, '06:20');
  await expect(highlighted(page)).toContainText(EXAM);
  expect(await cell.innerHTML()).toBe(running);
  await expect(page.locator('.month svg')).toHaveCount(0);
});

test('now: the laptop highlights what is on in week and day, a strip marks the gaps, and month is left alone', async ({ page }) => {
  test.skip(phone(page), 'the phone has its own tests');
  await signInAt(page, '08:20');
  const strip = page.locator('.hg-now');
  const block = page.locator('.hg-block.is-now');
  for (const view of ['week', 'day'] as const) {
    await setClock(page, '08:20');
    await open(page, view);
    await expect(block).toHaveCount(1);
    await expect(block).toHaveAccessibleName(/^Morning seminar, now,/);
    await expect(strip).toHaveCount(0);
    await expect(page.locator('.hg-gutter')).not.toContainText('8:20');
    await proofShot(page, `now-${view}`);

    await setClock(page, '09:10');
    await expect(block).toHaveCount(0);
    await expect(strip).toHaveText('Now, 9:10am');
    await expect(strip.locator(':not(.sr-only)')).toHaveCount(0);
    const top = (title: string) => page.locator('.is-today .hg-block', { hasText: title }).evaluate((el) => el.getBoundingClientRect().top);
    const middle = await strip.evaluate((el) => (el.getBoundingClientRect().top + el.getBoundingClientRect().bottom) / 2);
    const seminar = await top('Morning seminar');
    expect((middle - seminar) / (await top('Late breakfast') - seminar)).toBeCloseTo(70 / 90, 1);
    await proofShot(page, `now-${view}-gap`);
  }

  await open(page, 'month');
  await expect(item(page, 'Morning seminar')).toHaveCount(0);
  await expect(page.locator('.is-now, .now-gap, .hg-now')).toHaveCount(0);
  await proofShot(page, 'now-month');
});

test('now: something finished early stays highlighted but still fades', async ({ page }) => {
  await service.from('events').update({ is_completed: true, completed_at: at('08:10').toISOString() }).eq('user_id', DEV_USER_ID).in('title', ['Morning seminar', 'Early advising']).throwOnError();
  await signInAt(page, '08:20');
  await open(page, 'day');
  const ink = (title: string) => item(page, title).evaluate((el) => [el.querySelector('.title, .hg-title')!, el.querySelector('.meta, .hg-time')!].map((part) => getComputedStyle(part).color));
  await expect(item(page, 'Morning seminar')).toHaveClass(/is-now/);
  expect(await ink('Morning seminar')).toEqual(await ink('Early advising'));
  await proofShot(page, 'now-day-done');
});

test('now: the highlight slides with its row on the way to done', async ({ page }) => {
  test.skip(!phone(page), 'sliding is for the phone lists');
  await signInAt(page, '08:20');
  await open(page, 'day');
  const box = (await highlighted(page).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const y = box.y + box.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 60, y }] });
  for (const x of [75, 90, 105, 120]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + x, y }] });
  await expect(highlighted(page)).toHaveClass(/swiping/);
  const slid = await highlighted(page).evaluate((el) => ({
    mark: parseFloat(getComputedStyle(el, '::before').translate),
    words: new DOMMatrix(getComputedStyle(el.querySelector('.agenda-open')!).transform).e,
  }));
  expect(slid.mark).toBeGreaterThan(40);
  expect(slid.mark).toBeCloseTo(slid.words, 0);
  await proofShot(page, 'now-day-slide');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await expect(page.locator('.swiping')).toHaveCount(0);
});
