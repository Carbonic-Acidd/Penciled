import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { cleanWork, DEV_USER_ID, firstClassId, NY, phone, proofShot, service, signIn, startClean, TITLE, WORK } from './helpers';

test.beforeEach(startClean);

test('week view: 11:59pm work stays on its day, overnight and multi-day events', async ({ page }) => {
  test.skip(phone(page), 'the hour grid is the laptop week view');
  await cleanWork();
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  const today = todayIn(NY);
  const ev = (title: string, date: string, time: string, duration_minutes: number) =>
    ({ user_id: DEV_USER_ID, title, starts_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes, repeat: 'once' as const, weekdays: [], source: 'manual' as const });
  await service.from('events').insert([ev(`${TITLE} overnight`, today, '23:59', 60), ev(`${TITLE} trip`, today, '09:00', 3 * 1440)]);
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'exam', title: WORK, due_at: zonedToUtc(today, '23:59', NY).toISOString(), duration_minutes: 120, source: 'manual' });
  try {
    await signIn(page);
    // The day after today may fall in next week; day view on each side keeps this independent of the weekday.
    await page.goto(`/?view=day&date=${today}`);
    await expect(page.locator('.hg-block', { hasText: WORK })).toHaveCount(1);
    await expect(page.locator('.hg-block', { hasText: `${TITLE} overnight` })).toHaveCount(1);
    await expect(page.locator('.hg-span', { hasText: `${TITLE} trip` })).toHaveCount(1);
    // The exam ends with its day: its block's bottom is the grid's bottom, not past it.
    const [block, body] = await Promise.all([page.locator('.hg-block', { hasText: WORK }).boundingBox(), page.locator('.hg-body').boundingBox()]);
    expect(block!.y + block!.height).toBeLessThanOrEqual(body!.y + body!.height + 1);
    await page.goto(`/?view=day&date=${addDays(today, 1)}`);
    await expect(page.locator('.hg-block', { hasText: WORK })).toHaveCount(0);
    await expect(page.locator('.hg-block.cont-before', { hasText: `${TITLE} overnight` })).toHaveCount(1);
  } finally {
    await cleanWork();
    await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  }
});

test('week view: dragging 11:59pm work to another day keeps its time', async ({ page }) => {
  test.skip(phone(page), 'dragging is on the laptop hour grid');
  await cleanWork();
  const today = todayIn(NY);
  const other = weekdayOf(today) === 0 ? addDays(today, 1) : addDays(today, -1);
  const { data: work } = await service.from('coursework')
    .insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at: zonedToUtc(today, '23:59', NY).toISOString(), source: 'manual' })
    .select('id').single();
  try {
    await signIn(page);
    await page.goto(`/?view=week&date=${today}`);
    const block = page.locator('.hg-block', { hasText: WORK });
    await expect(block).toBeVisible();
    await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
    await block.scrollIntoViewIfNeeded();
    const [from, to] = await Promise.all([block.boundingBox(), page.locator('.hg-col').nth(weekdayOf(other)).boundingBox()]);
    const y = from!.y + from!.height / 2;
    await page.mouse.move(from!.x + from!.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(to!.x + to!.width / 2, y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => {
      const { data } = await service.from('coursework').select('due_at').eq('id', work!.id).single();
      return data && new Date(data.due_at).toISOString();
    }).toBe(zonedToUtc(other, '23:59', NY).toISOString());
  } finally {
    await cleanWork();
  }
});

const LENGTH_DAY = '2031-03-05';
const stored = async (table: 'events' | 'coursework') =>
  (await service.from(table).select('duration_minutes, is_edited').eq('user_id', DEV_USER_ID).in('title', [`${TITLE} pottery`, WORK])).data;
const block = (page: Page, title: string) => page.locator('.hg-block', { hasText: title });

async function pullEnd(page: Page, title: string, by: number) {
  await block(page, title).scrollIntoViewIfNeeded();
  const box = (await block(page, title).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height - 3];
  await page.mouse.move(x, y);
  expect(await page.evaluate(([px, py]) => getComputedStyle(document.elementFromPoint(px, py)!).cursor, [x, y])).toBe('ns-resize');
  await page.mouse.down();
  await page.mouse.move(x, y + by, { steps: 8 });
}

async function openLengthDay(page: Page) {
  await signIn(page);
  await page.goto(`/?view=day&date=${LENGTH_DAY}`);
  await expect(block(page, `${TITLE} pottery`)).toBeVisible();
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
}

test.describe('dragging the end of a block', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 760, 'dragging is on the laptop hour grid');

  test.beforeEach(async () => {
    await cleanWork();
    const event = (title: string, time: string, duration_minutes: number, repeat: 'once' | 'weekly') => ({
      user_id: DEV_USER_ID, title: `${TITLE} ${title}`, starts_at: zonedToUtc(LENGTH_DAY, time, NY).toISOString(), duration_minutes, repeat,
      weekdays: repeat === 'weekly' ? [weekdayOf(LENGTH_DAY)] : [], source: 'quick_add' as const,
    });
    await service.from('events').insert([event('pottery', '14:00', 80, 'once'), event('dinner', '15:45', 60, 'once'), event('choir', '18:00', 60, 'weekly')]);
    await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'exam', title: WORK, due_at: zonedToUtc(LENGTH_DAY, '11:00', NY).toISOString(), source: 'manual' });
  });
  test.afterEach(async () => {
    await cleanWork();
    await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  });

  test('changes when it ends, and Undo puts the stored length back', async ({ page }) => {
    await openLengthDay(page);
    await expect(block(page, `${TITLE} choir`).locator('.hg-edge')).toHaveCount(0);

    await pullEnd(page, `${TITLE} pottery`, 44);
    await expect(block(page, `${TITLE} pottery`).locator('.hg-time')).toHaveText('2pm–4pm');
    await proofShot(page, 'event-length');
    await page.route('**/rest/v1/events?select=*', async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      await route.continue();
    });
    await page.mouse.up();
    await expect(page.locator('.toast', { hasText: 'Now ends at 4pm' })).toBeVisible();
    expect(await block(page, `${TITLE} pottery`).locator('.hg-time').textContent()).toBe('2pm–4pm');
    await expect(page.locator('.modal')).toHaveCount(0);
    expect(await stored('events')).toEqual([{ duration_minutes: 120, is_edited: true }]);
    const [long, beside] = await Promise.all([block(page, `${TITLE} pottery`).boundingBox(), block(page, `${TITLE} dinner`).boundingBox()]);
    expect(long!.x + long!.width).toBeLessThanOrEqual(beside!.x);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(block(page, `${TITLE} pottery`).locator('.hg-time')).toHaveText('2pm–3:20pm');
    expect(await stored('events')).toEqual([{ duration_minutes: 80, is_edited: false }]);

    await pullEnd(page, WORK, 32);
    await page.mouse.up();
    await expect(page.locator('.toast', { hasText: 'Now ends at 12:30pm' })).toBeVisible();
    expect(await stored('coursework')).toEqual([{ duration_minutes: 90, is_edited: true }]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => stored('coursework')).toEqual([{ duration_minutes: null, is_edited: false }]);
  });

  test('a click on the edge opens the item, Escape and a failed save leave its length alone', async ({ page }) => {
    await openLengthDay(page);
    const time = block(page, `${TITLE} pottery`).locator('.hg-time');
    await pullEnd(page, `${TITLE} pottery`, 60);
    await expect(time).toHaveText('2pm–4:15pm');
    await page.keyboard.press('Escape');
    await expect(time).toHaveText('2pm–3:20pm');
    await page.mouse.up();
    await expect(page.locator('.modal')).toHaveCount(0);

    await page.route('**/rest/v1/events?id=*', (route) => route.abort());
    await pullEnd(page, `${TITLE} pottery`, 60);
    await page.mouse.up();
    await expect(page.locator('.toast', { hasText: `Couldn’t change when ${TITLE} pottery ends` })).toBeVisible({ timeout: 20_000 });
    await expect(time).toHaveText('2pm–3:20pm');

    await pullEnd(page, `${TITLE} pottery`, 2);
    await page.mouse.up();
    await expect(page.locator('.modal')).toBeVisible();
    expect(await stored('events')).toEqual([{ duration_minutes: 80, is_edited: false }]);
  });

  test('a second pull before the calendar has reloaded starts from the new length', async ({ page }) => {
    await openLengthDay(page);
    const time = block(page, `${TITLE} pottery`).locator('.hg-time');
    let reload = () => {};
    const held = new Promise<void>((done) => (reload = done));
    await page.route('**/rest/v1/events?select=*', async (route) => {
      await held;
      await route.continue();
    });
    await pullEnd(page, `${TITLE} pottery`, 44);
    await page.mouse.up();
    await expect(page.locator('.toast', { hasText: 'Now ends at 4pm' })).toBeVisible();

    await pullEnd(page, `${TITLE} pottery`, -32);
    await expect(time).toHaveText('2pm–3:30pm');
    await page.mouse.up();
    await expect(page.locator('.toast', { hasText: 'Now ends at 3:30pm' })).toBeVisible();
    await expect(page.locator('.modal')).toHaveCount(0);
    await expect(time).toHaveText('2pm–3:30pm');
    expect(await stored('events')).toEqual([{ duration_minutes: 90, is_edited: true }]);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => stored('events')).toEqual([{ duration_minutes: 120, is_edited: true }]);
    await expect(time).toHaveText('2pm–4pm');
    reload();
  });

  test('turning to another day during a pull cancels it', async ({ page }) => {
    await openLengthDay(page);
    await pullEnd(page, `${TITLE} pottery`, 44);
    await page.keyboard.press('ArrowRight');
    await expect(block(page, `${TITLE} pottery`)).toHaveCount(0);
    const saves: string[] = [];
    page.on('request', (r) => r.method() === 'PATCH' && saves.push(r.url()));
    await page.mouse.up();
    await page.keyboard.press('ArrowLeft');
    await expect(block(page, `${TITLE} pottery`).locator('.hg-time')).toHaveText('2pm–3:20pm');
    expect(saves).toEqual([]);
    expect(await stored('events')).toEqual([{ duration_minutes: 80, is_edited: false }]);
  });
});

test('an event longer than a month stays on the calendar until it ends', async ({ page }) => {
  const today = todayIn(NY);
  const ev = (title: string, date: string, duration_minutes: number) => ({ user_id: DEV_USER_ID, title: `${TITLE} ${title}`, starts_at: zonedToUtc(date, '09:00', NY).toISOString(), duration_minutes });
  await service.from('events').insert([ev('co-op', addDays(today, -90), 100 * 1440), ev('afterwards', addDays(today, 11), 60)]).throwOnError();
  try {
    await signIn(page);
    await page.goto(`/?view=day&date=${today}`);
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} co-op`) }).first()).toBeVisible();
    await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
    await proofShot(page, 'long-event');
    await page.goto(`/?view=day&date=${addDays(today, 11)}`);
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} afterwards`) }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} co-op`) })).toHaveCount(0);
  } finally {
    await startClean();
  }
});
