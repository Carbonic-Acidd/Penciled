import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { cleanWork, CS_ID, DEV_USER_ID, firstClassId, MATH_ID, NY, phone, proofShot, service, signIn, startClean, TITLE, WORK } from './helpers';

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

const day = (page: Page, date: string) => page.locator(`.month-cell[data-date="${date}"]`);

async function lift(page: Page, title: string, from: string, to: string) {
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
  await day(page, from).locator('.chip', { hasText: title }).hover();
  await page.mouse.down();
  await day(page, to).hover({ position: { x: 70, y: 60 }, force: true });
}

async function openMonth(page: Page, date: string) {
  await signIn(page);
  await page.goto(`/?view=month&date=${date}`);
}

test('month view: dragging 11:59pm work across a clock change keeps its time, and Undo puts it back', async ({ page }) => {
  test.skip(phone(page), 'the phone month has no titles to drag');
  await cleanWork();
  const due = (date: string) => zonedToUtc(date, '23:59', NY).toISOString();
  const { data: work } = await service.from('coursework')
    .insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at: due('2031-03-07'), source: 'quick_add' })
    .select('id').single();
  const stored = async () => {
    const { data } = await service.from('coursework').select('due_at, is_edited').eq('id', work!.id).single();
    return data && [new Date(data.due_at).toISOString(), data.is_edited];
  };
  const chip = (date: string) => day(page, date).locator('.chip', { hasText: WORK });
  const carried = page.locator('.carried');
  const landing = page.locator('.landing');
  const toast = page.locator('.toast', { hasText: 'Moved' });
  try {
    await openMonth(page, '2031-03-01');
    await lift(page, WORK, '2031-03-07', '2031-03-10');
    await expect(carried).toHaveText(WORK);
    await expect(landing).toHaveCount(1);
    await expect(landing).toHaveAttribute('data-date', '2031-03-10');
    const [cell, chipBox] = [(await landing.boundingBox())!, (await carried.boundingBox())!];
    const cursor = { x: cell.x + 70, y: cell.y + 60 };
    expect(cursor.x).toBeGreaterThan(chipBox.x);
    expect(cursor.x).toBeLessThan(chipBox.x + chipBox.width / 2);
    expect(cursor.y).toBeGreaterThan(chipBox.y);
    expect(cursor.y).toBeLessThan(chipBox.y + chipBox.height);
    await proofShot(page, 'month-drag');
    await page.keyboard.press('Escape');
    await expect(carried).toHaveCount(0);
    await expect(landing).toHaveCount(0);
    await day(page, '2031-03-07').hover();
    await page.mouse.up();

    await lift(page, WORK, '2031-03-07', '2031-03-10');
    await chip('2031-03-07').hover();
    await expect(carried).toBeVisible();
    await expect(landing).toHaveCount(0);
    await page.mouse.up();
    await lift(page, WORK, '2031-03-07', '2031-03-10');
    await page.getByRole('heading', { level: 1 }).hover();
    await expect(landing).toHaveCount(0);
    await page.mouse.up();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(toast).toHaveCount(0);
    expect(await stored()).toEqual([due('2031-03-07'), false]);

    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/rest/v1/coursework*', async (route) => {
      if (route.request().method() === 'PATCH') await held;
      await route.continue();
    });
    await lift(page, WORK, '2031-03-07', '2031-04-02');
    await page.mouse.up();
    await expect(chip('2031-04-02')).toBeVisible();
    await expect(chip('2031-03-07')).toHaveCount(0);
    answer();
    await expect(toast).toContainText('Moved to Wed, Apr 2, 11:59pm');
    expect(await stored()).toEqual([due('2031-04-02'), true]);
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(chip('2031-03-07')).toBeVisible();
    await expect.poll(stored).toEqual([due('2031-03-07'), false]);

    const refuse = (route: Route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 500, json: { message: 'no' } }) : route.fallback());
    await page.route('**/rest/v1/coursework*', refuse);
    await lift(page, WORK, '2031-03-07', '2031-03-10');
    await page.mouse.up();
    await expect(page.locator('.toast')).toContainText(`Couldn’t move ${WORK}`);
    await expect(chip('2031-03-07')).toBeVisible();
    await expect(chip('2031-03-10')).toHaveCount(0);
    expect(await stored()).toEqual([due('2031-03-07'), false]);
    await page.unroute('**/rest/v1/coursework*', refuse);

    await chip('2031-03-07').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await lift(page, WORK, '2031-03-07', '2031-03-10');
    await expect(carried).toBeVisible();
    await cleanWork();
    await expect(carried).toHaveCount(0);
    await page.mouse.up();
    await expect(toast).toHaveCount(0);
  } finally {
    await cleanWork();
  }
});

test('month view: a long event moves by the days dragged, a weekly one stays put, and nothing moves offline', async ({ page, context }) => {
  test.skip(phone(page), 'the phone month has no titles to drag');
  const ev = (title: string, date: string, duration_minutes: number, repeat: 'once' | 'weekly') =>
    ({ user_id: DEV_USER_ID, title, starts_at: zonedToUtc(date, '09:00', NY).toISOString(), duration_minutes, repeat, weekdays: repeat === 'weekly' ? [weekdayOf(date)] : [], source: 'manual' as const });
  await service.from('events').insert([ev(`${TITLE} trip`, '2031-03-04', 2 * 1440, 'once'), ev(`${TITLE} weekly`, '2031-03-05', 60, 'weekly')]);
  try {
    await openMonth(page, '2031-03-01');
    await lift(page, `${TITLE} weekly`, '2031-03-05', '2031-03-13');
    await expect(page.locator('.carried, .landing')).toHaveCount(0);
    await page.mouse.up();

    await lift(page, `${TITLE} trip`, '2031-03-05', '2031-03-13');
    await expect(page.locator('.carried')).toHaveCount(1);
    await expect.poll(() => page.locator('.landing').evaluateAll((cells) => cells.map((c) => (c as HTMLElement).dataset.date))).toEqual(['2031-03-12', '2031-03-13', '2031-03-14']);
    await proofShot(page, 'month-drag-long');
    await page.mouse.up();
    await expect(page.locator('.toast', { hasText: 'Moved' })).toContainText('Moved to Wed, Mar 12, 9am');
    const { data } = await service.from('events').select('title, starts_at, duration_minutes').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`).order('title');
    expect(data!.map((e) => [e.title, new Date(e.starts_at).toISOString(), e.duration_minutes])).toEqual([
      [`${TITLE} trip`, zonedToUtc('2031-03-12', '09:00', NY).toISOString(), 2880],
      [`${TITLE} weekly`, zonedToUtc('2031-03-05', '09:00', NY).toISOString(), 60],
    ]);

    await context.setOffline(true);
    await lift(page, `${TITLE} trip`, '2031-03-13', '2031-03-20');
    await page.mouse.up();
    await expect(page.locator('.toast', { hasText: 'You’re offline' })).toBeVisible();
    await expect(day(page, '2031-03-13').locator('.chip', { hasText: 'trip' })).toBeVisible();
  } finally {
    await startClean();
  }
});

test('month view: an exam dragged to another class day takes that meeting, and Undo gives back the time it was saved with', async ({ page }) => {
  test.skip(phone(page), 'the phone month has no titles to drag');
  await cleanWork();
  const today = todayIn(NY);
  const monday = addDays(today, 8 - weekdayOf(today));
  const wednesday = addDays(monday, 2);
  const { data: exam } = await service.from('coursework')
    .insert({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'exam', title: WORK, due_at: zonedToUtc(monday, '11:50', NY).toISOString(), duration_minutes: 60, source: 'manual' })
    .select('id').single();
  const stored = async () => {
    const { data } = await service.from('coursework').select('due_at, duration_minutes').eq('id', exam!.id).single();
    return data && [new Date(data.due_at).toISOString(), data.duration_minutes];
  };
  try {
    await openMonth(page, monday);
    await lift(page, WORK, monday, wednesday);
    await page.mouse.up();
    const toast = page.locator('.toast', { hasText: 'Moved' });
    await expect(toast).toContainText('2:50pm');
    expect(await stored()).toEqual([zonedToUtc(wednesday, '14:50', NY).toISOString(), 100]);
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(stored).toEqual([zonedToUtc(monday, '11:50', NY).toISOString(), 60]);
  } finally {
    await cleanWork();
  }
});

const LENGTH_DAY = '2031-03-05';
const stored = async (table: 'events' | 'coursework') =>
  (await service.from(table).select('duration_minutes, is_edited').eq('user_id', DEV_USER_ID).in('title', [`${TITLE} pottery`, WORK])).data;
const block = (page: Page, title: string) => page.locator('.hg-block', { hasText: title });

async function pullEnd(page: Page, title: string, by: number, fromLeft?: number) {
  await block(page, title).scrollIntoViewIfNeeded();
  const box = (await block(page, title).boundingBox())!;
  const [x, y] = [box.x + (fromLeft ?? box.width / 2), box.y + box.height - 3];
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
    await expect(block(page, `${TITLE} pottery`).locator('.hg-time')).toHaveText('2–4pm');
    await proofShot(page, 'event-length');
    await page.route('**/rest/v1/events?select=*', async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      await route.continue();
    });
    await page.mouse.up();
    await expect(page.locator('.toast', { hasText: 'Now ends at 4pm' })).toBeVisible();
    expect(await block(page, `${TITLE} pottery`).locator('.hg-time').textContent()).toBe('2–4pm');
    await expect(page.locator('.modal')).toHaveCount(0);
    expect(await stored('events')).toEqual([{ duration_minutes: 120, is_edited: true }]);
    const [long, over] = await Promise.all([block(page, `${TITLE} pottery`).boundingBox(), block(page, `${TITLE} dinner`).boundingBox()]);
    expect(over!.x - long!.x).toBeCloseTo(10, 0);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(block(page, `${TITLE} pottery`).locator('.hg-time')).toHaveText('2–3:20pm');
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
    await expect(time).toHaveText('2–4:15pm');
    await page.keyboard.press('Escape');
    await expect(time).toHaveText('2–3:20pm');
    await page.mouse.up();
    await expect(page.locator('.modal')).toHaveCount(0);

    await page.keyboard.down('Control');
    await pullEnd(page, `${TITLE} pottery`, 60);
    await expect(time).toHaveText('2–3:20pm');
    await page.mouse.up();
    await page.keyboard.up('Control');
    await expect(page.locator('.modal')).toHaveCount(0);

    await page.route('**/rest/v1/events?id=*', (route) => route.abort());
    await pullEnd(page, `${TITLE} pottery`, 60);
    await page.mouse.up();
    await expect(page.locator('.toast', { hasText: `Couldn’t change when ${TITLE} pottery ends` })).toBeVisible({ timeout: 20_000 });
    await expect(time).toHaveText('2–3:20pm');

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

    const besideTheBlockOverIt = 6;
    await pullEnd(page, `${TITLE} pottery`, -32, besideTheBlockOverIt);
    await expect(time).toHaveText('2–3:30pm');
    await page.mouse.up();
    await expect(page.locator('.toast', { hasText: 'Now ends at 3:30pm' })).toBeVisible();
    await expect(page.locator('.modal')).toHaveCount(0);
    await expect(time).toHaveText('2–3:30pm');
    expect(await stored('events')).toEqual([{ duration_minutes: 90, is_edited: true }]);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => stored('events')).toEqual([{ duration_minutes: 120, is_edited: true }]);
    await expect(time).toHaveText('2–4pm');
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
    await expect(block(page, `${TITLE} pottery`).locator('.hg-time')).toHaveText('2–3:20pm');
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

const clearMeetings = () => service.from('occurrence_completions').delete().eq('class_id', MATH_ID);
const shown = (page: Page, title: string) => page.locator('.chip, .hg-block, .hg-span, .agenda-item', { hasText: title }).first();
const choose = async (page: Page, title: string, action: string) => {
  await shown(page, title).click({ button: 'right' });
  await page.getByRole('menuitem', { name: action, exact: true }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  return shown(page, title);
};

test('right-click menu: marks an item done without opening it, and takes it back', async ({ page }) => {
  test.skip(phone(page), 'phones swipe');
  await cleanWork();
  await clearMeetings();
  const today = todayIn(NY);
  const monday = addDays(today, 1 - weekdayOf(today));
  const { data: work } = await service.from('coursework')
    .insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at: zonedToUtc(monday, '23:59', NY).toISOString(), source: 'manual' })
    .select('id').single();
  const isDone = async () => (await service.from('coursework').select('is_completed').eq('id', work!.id).single()).data!.is_completed;
  const meetings = async () => (await service.from('occurrence_completions').select('occurrence_date, occurrence_time').eq('class_id', MATH_ID)).data;
  const weekly = { user_id: DEV_USER_ID, title: `${TITLE} weekly`, starts_at: zonedToUtc(addDays(monday, -7), '09:00', NY).toISOString(), duration_minutes: 30, repeat: 'weekly' as const, weekdays: [1], source: 'manual' as const };
  const { data: event } = await service.from('events').insert(weekly).select('id').single();
  await service.from('events').insert({ ...weekly, title: `${TITLE} trip`, starts_at: zonedToUtc(monday, '09:00', NY).toISOString(), duration_minutes: 2 * 1440, repeat: 'once', weekdays: [] });
  try {
    await signIn(page);
    for (const [view, width] of [['month', 1280], ['week', 1280], ['day', 900]] as const) {
      await page.setViewportSize({ width, height: 820 });
      await page.goto(`/?view=${view}&date=${monday}`);
      await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
      await shown(page, WORK).click({ button: 'right' });
      await expect(page.getByRole('menuitem')).toHaveText(['Mark done', 'Edit']);
      await proofShot(page, `right-click-${view}`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(await choose(page, WORK, 'Mark done')).toHaveClass(/done/);
      await expect(page.getByRole('status').filter({ hasText: `Marked done: ${WORK}` })).toHaveCount(1);
      await expect.poll(isDone).toBe(true);
      await proofShot(page, `right-click-${view}-done`);
      await expect(await choose(page, WORK, 'Mark not done')).not.toHaveClass(/done/);
      await expect.poll(isDone).toBe(false);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto(`/?view=week&date=${monday}`);
    await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
    await choose(page, 'MATH 2331', 'Mark done');
    await expect.poll(meetings).toEqual([{ occurrence_date: monday, occurrence_time: '10:30:00' }]);
    await expect(page.locator('.hg-block.done', { hasText: 'MATH 2331' })).toHaveCount(1);
    await choose(page, `${TITLE} weekly`, 'Mark done');
    await expect.poll(async () => (await service.from('occurrence_completions').select('occurrence_date').eq('event_id', event!.id)).data).toEqual([{ occurrence_date: monday }]);
    await expect(await choose(page, `${TITLE} trip`, 'Mark done')).toHaveClass(/done/);
    await choose(page, WORK, 'Edit');
    await expect(page).toHaveURL(new RegExp(`/coursework/${work!.id}`));
  } finally {
    await cleanWork();
    await clearMeetings();
    await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  }
});

test('right-click menu: keyboard, clicking away, screen edges, touch and a failed save', async ({ page }) => {
  test.skip(phone(page), 'phones swipe');
  await cleanWork();
  const today = todayIn(NY);
  const due_at = zonedToUtc(today, '14:00', NY).toISOString();
  const { data: work } = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at, source: 'manual' }).select('id').single();
  const menu = page.getByRole('menu');
  try {
    await signIn(page);
    await page.goto(`/?view=day&date=${today}`);
    await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
    const item = shown(page, WORK);

    await item.focus();
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Mark done' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Mark done' })).toBeFocused();
    await page.keyboard.press('w');
    await expect(page).toHaveURL(/view=day/);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(item).toBeFocused();

    await item.click({ button: 'right', position: { x: 10, y: 10 } });
    await item.click({ position: { x: 400, y: 10 } });
    await expect(menu).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await item.click({ button: 'right' });
    await expect(menu).toBeVisible();
    await page.mouse.wheel(0, 2);
    await page.waitForTimeout(100);
    await expect(menu).toBeVisible();
    await page.mouse.wheel(0, 40);
    await expect(menu).toHaveCount(0);

    await item.evaluate((el) => el.dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'touch' })));
    await expect(menu).toHaveCount(0);

    await item.evaluate((el) => el.dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'mouse', clientX: innerWidth - 2, clientY: innerHeight - 2 })));
    await expect(menu).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');

    await page.goto(`/?view=day&date=${addDays(today, 1)}`);
    await page.getByRole('button', { name: 'Previous' }).click();
    await item.click({ button: 'right' });
    await menu.click({ position: { x: 3, y: 3 } });
    await page.keyboard.press('w');
    await expect(page).toHaveURL(/view=day/);
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Mark done' })).toBeFocused();
    await page.goBack();
    await expect(item).toHaveCount(0);
    await page.goForward();
    await expect(item).toBeVisible();
    await expect(menu).toHaveCount(0);

    const box = (await item.boundingBox())!;
    await page.mouse.move(box.x + 30, box.y + 10);
    await page.keyboard.down('Control');
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + 140, { steps: 6 });
    await expect(page.locator('.hg-ghost')).toHaveCount(0);
    await page.mouse.up();
    await page.keyboard.up('Control');

    await page.route('**/rest/v1/coursework?id=*', (r) => (r.request().method() === 'PATCH' ? r.fulfill({ status: 500, json: { message: 'no' } }) : r.continue()));
    await choose(page, WORK, 'Mark done');
    await expect(page.locator('.toast', { hasText: `Couldn’t mark ${WORK} done` })).toBeVisible();
    await expect(item).not.toHaveClass(/done/);
    const { data } = await service.from('coursework').select('due_at, is_completed').eq('id', work!.id).single();
    expect([new Date(data!.due_at).toISOString(), data!.is_completed]).toEqual([due_at, false]);
  } finally {
    await cleanWork();
  }
});

test.describe('a crowded hour of the week', () => {
  const DAY = '2031-03-12';
  const add = (name: string, time: string, minutes: number) => ({ user_id: DEV_USER_ID, title: `${TITLE} ${name}`, starts_at: zonedToUtc(DAY, time, NY).toISOString(), duration_minutes: minutes, source: 'manual' });
  const fill = (...events: ReturnType<typeof add>[]) => service.from('events').insert(events).throwOnError();
  const openWeek = async (page: Page) => {
    await signIn(page);
    await page.goto(`/?view=week&date=${DAY}`);
    await expect(page.locator('.hg-block').first()).toBeVisible();
    await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
  };
  test.beforeEach(async ({ page }) => {
    test.skip(phone(page));
    await startClean();
  });
  test.afterEach(startClean);

  const startShown = (block: Locator) => block.evaluate((el) => {
    const time = el.querySelector('.hg-time')!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const start = el.querySelector('.hg-start')!.getBoundingClientRect();
    if (start.top >= Math.min(time.bottom, box.bottom) - 1 || start.left >= box.right - 1) return 'hidden';
    return start.right <= box.right + 0.5 && start.bottom <= box.bottom + 0.5 ? 'whole' : 'cut';
  });

  test('every block keeps room to click, and a start time is whole or not there', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 820 });
    await fill(add('a', '09:00', 480), add('b', '10:00', 420), add('c', '11:00', 360), add('d', '12:30', 45), add('e', '12:30', 45), add('f', '12:30', 45));
    await openWeek(page);
    const blocks = page.locator('.hg-block', { hasText: TITLE });
    await expect(blocks).toHaveCount(6);
    for (const block of await blocks.all()) {
      expect((await block.boundingBox())!.width).toBeGreaterThan(18);
      expect(await startShown(block)).not.toBe('cut');
    }
    await expect(blocks.filter({ hasText: `${TITLE} d` }).locator('.hg-start')).toHaveText('12:30');
  });

  test('a click on the name of a block opens that block, not the end of the one beneath', async ({ page }) => {
    await fill(add('under', '12:00', 80), add('over', '13:00', 60));
    await openWeek(page);
    const over = (await page.locator('.hg-block', { hasText: `${TITLE} over` }).boundingBox())!;
    await page.mouse.click(over.x + over.width / 2, over.y + 16);
    await expect(page.getByRole('dialog')).toContainText(`${TITLE} over`);
  });

  for (const size of ['20px', '24px']) {
    test(`browser text at ${size} keeps the start time`, async ({ page }) => {
      await fill(add('short', '12:00', 45), add('with quite a long name here', '14:00', 60));
      await page.addInitScript((fontSize) => document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = fontSize)), size);
      await openWeek(page);
      for (const block of await page.locator('.hg-block', { hasText: TITLE }).all()) expect(await startShown(block)).toBe('whole');
    });
  }

  test('a deadline lying over something keeps its time', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 820 });
    await cleanWork();
    try {
      await fill(add('shift', '09:00', 240));
      await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at: zonedToUtc(DAY, '10:30', NY).toISOString(), source: 'manual' }).throwOnError();
      await openWeek(page);
      expect(await startShown(page.locator('.hg-block', { hasText: WORK }))).toBe('whole');
    } finally {
      await cleanWork();
    }
  });
});
