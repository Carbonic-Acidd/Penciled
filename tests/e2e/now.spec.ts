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
  await expect(highlighted(page).locator('.now-time')).toHaveText('8:20am');
  await expect(gap(page)).toHaveCount(0);
  await proofShot(page, 'now-day');

  await setClock(page, '09:10');
  await expect(highlighted(page)).toHaveCount(0);
  await expect(gap(page)).toHaveText('Now, 9:10am');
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

test('now: a phone month points at now in today’s cell and in the list below', async ({ page }) => {
  test.skip(!phone(page), 'the laptop month shows nothing');
  await signInAt(page, '08:20');
  await open(page, 'month');
  const arrow = page.locator('.now-arrow');
  await expect(arrow).toHaveCount(1);
  await expect(page.locator('.month-cell.today .bar').nth(1).locator('.now-arrow')).toHaveCount(1);
  await expect(highlighted(page)).toContainText('Morning seminar');
  await proofShot(page, 'now-month');
  await highlighted(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await proofShot(page, 'now-month-list');

  await setClock(page, '09:10');
  await expect(page.locator('.month-cell.today .bar').nth(2).locator('.now-arrow')).toHaveCount(1);

  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'exam', title: EXAM, due_at: at('06:00').toISOString(), duration_minutes: 45 }).throwOnError();
  await page.clock.setFixedTime(at('06:20'));
  await open(page, 'month');
  await expect(highlighted(page)).toContainText(EXAM);
  await expect(page.locator('.month-cell.today .mark-row .now-arrow')).toHaveCount(1);
  await expect(arrow).toHaveCount(1);
});

test('now: the laptop marks week and day beside the hours, never through the words, and leaves month alone', async ({ page }) => {
  test.skip(phone(page), 'the phone has its own tests');
  await signInAt(page, '08:20');
  for (const view of ['week', 'day'] as const) {
    await open(page, view);
    await expect(page.locator('.hg-now')).toHaveCount(1);
    await expect(page.locator('.hg-gutter .now-time')).toHaveText('8:20');
    await expect(page.locator('.hg-gutter').getByText('8am', { exact: true })).toBeVisible();
    const seminar = page.locator('.hg-block.is-now');
    await expect(seminar).toHaveCount(1);
    await expect(seminar).toHaveAccessibleName(/^Morning seminar, now,/);
    const onTop = await seminar.evaluate((block) => {
      const line = document.querySelector('.hg-now')!;
      return !!(line.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) && getComputedStyle(line).zIndex === 'auto';
    });
    expect(onTop).toBe(true);
    await proofShot(page, `now-${view}`);
  }
  await setClock(page, '08:05');
  await expect(page.locator('.hg-gutter').getByText('8am', { exact: true })).toBeHidden();
  await setClock(page, '09:10');
  await expect(page.locator('.hg-block.is-now')).toHaveCount(0);
  await proofShot(page, 'now-day-gap');

  await open(page, 'month');
  await expect(item(page, 'Morning seminar')).toHaveCount(0);
  await expect(page.locator('.is-now, .now-gap, .now-time, .now-arrow, .hg-now')).toHaveCount(0);
  await proofShot(page, 'now-month');
});
