import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { cleanWork, DEV_USER_ID, firstClassId, MATH_ID, NY, phone, proofShot, service, signIn, startClean, TITLE, WORK } from './helpers';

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

const clearMeetings = () => service.from('occurrence_completions').delete().eq('class_id', MATH_ID);
const checkOff = async (page: Page, title: string) => {
  const block = page.locator('.chip, .hg-block, .hg-span', { hasText: title }).first();
  await block.scrollIntoViewIfNeeded();
  await block.hover();
  const tick = block.locator('+ .tick');
  await expect(tick).toBeVisible();
  await tick.click();
  return block;
};

test('checking off on a laptop: the box on an item marks it done without opening it, and takes it back', async ({ page }) => {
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
    for (const view of ['month', 'week']) {
      await page.goto(`/?view=${view}&date=${monday}`);
      await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
      const block = await checkOff(page, WORK);
      await expect(block).toHaveClass(/done/);
      await expect(page.getByRole('status').filter({ hasText: `Marked done: ${WORK}` })).toHaveCount(1);
      await expect.poll(isDone).toBe(true);
      await proofShot(page, `check-off-${view}`);
      await block.locator('+ .tick').click();
      await expect(block).not.toHaveClass(/done/);
      await expect.poll(isDone).toBe(false);
      await block.focus();
      await page.keyboard.press('x');
      await expect(block).toHaveClass(/done/);
      await expect.poll(isDone).toBe(true);
      await page.keyboard.press('x');
      await expect.poll(isDone).toBe(false);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await page.locator('.hg-block', { hasText: WORK }).focus();
    const math = await checkOff(page, 'MATH 2331');
    await expect(math).toHaveClass(/done/);
    await expect.poll(meetings).toEqual([{ occurrence_date: monday, occurrence_time: '10:30:00' }]);
    await expect(page.locator('.hg-block.done', { hasText: 'MATH 2331' })).toHaveCount(1);
    await page.keyboard.press('x');
    await expect.poll(meetings).toEqual([]);
    expect(await isDone()).toBe(false);
    await page.keyboard.press('x');
    await expect.poll(meetings).toHaveLength(1);
    await checkOff(page, `${TITLE} weekly`);
    await expect.poll(async () => (await service.from('occurrence_completions').select('occurrence_date').eq('event_id', event!.id)).data).toEqual([{ occurrence_date: monday }]);
    await expect(await checkOff(page, `${TITLE} trip`)).toHaveClass(/done/);
    await page.mouse.move(0, 0);
    await expect(page.locator(':focus + .tick:visible')).toHaveCount(1);
    await page.locator(':focus').blur();
    await expect(page.locator('.tick:visible')).toHaveCount(0);
    await math.click({ position: { x: 20, y: 10 } });
    await expect(page.getByRole('dialog')).toBeVisible();
  } finally {
    await cleanWork();
    await clearMeetings();
    await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  }
});

test('checking off on a laptop: one that can’t be saved goes back, and pressing the box never moves the item', async ({ page }) => {
  test.skip(phone(page), 'phones swipe');
  await cleanWork();
  const today = todayIn(NY);
  const due_at = zonedToUtc(today, '14:00', NY).toISOString();
  const { data: work } = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at, source: 'manual' }).select('id').single();
  try {
    await signIn(page);
    await page.goto(`/?view=day&date=${today}`);
    await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
    const block = page.locator('.hg-block', { hasText: WORK });
    await block.scrollIntoViewIfNeeded();
    await block.hover();
    await expect(block.locator('+ .tick')).toBeVisible();
    const box = (await block.locator('+ .tick').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 100, box.y + 130, { steps: 6 });
    await expect(page.locator('.hg-ghost')).toHaveCount(0);
    await page.mouse.up();
    await page.route('**/rest/v1/coursework?id=*', (r) => (r.request().method() === 'PATCH' ? r.fulfill({ status: 500, json: { message: 'no' } }) : r.continue()));
    await checkOff(page, WORK);
    await expect(page.locator('.toast', { hasText: `Couldn’t mark ${WORK} done` })).toBeVisible();
    await expect(block).not.toHaveClass(/done/);
    await expect(page).toHaveURL(/view=day/);
    const { data } = await service.from('coursework').select('due_at, is_completed').eq('id', work!.id).single();
    expect([new Date(data!.due_at).toISOString(), data!.is_completed]).toEqual([due_at, false]);
  } finally {
    await cleanWork();
  }
});
