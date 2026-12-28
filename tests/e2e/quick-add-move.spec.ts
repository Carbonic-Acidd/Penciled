import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, item, NY, openAddSheet, phone, proofShot, SEMESTER_ID, service, signIn, startClean } from './helpers';

const NAME = 'WOMB 9341 Marsupial Studies';
const today = todayIn(NY);
const wednesday = addDays(today, 14 - weekdayOf(today) + 3);
const thursday = addDays(wednesday, 1);
const said = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });
const at = (date: string, time: string) => zonedToUtc(date, time, NY).toISOString();
let classId = '';

const clean = async () => {
  await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME);
  await service.from('events').delete().eq('user_id', DEV_USER_ID).eq('title', NAME);
  await service.from('quick_add_batches').delete().eq('user_id', DEV_USER_ID);
};
const moved = async () => (await service.from('events').select('starts_at, duration_minutes, color').eq('user_id', DEV_USER_ID).eq('title', NAME)).data!
  .map((e) => ({ ...e, starts_at: new Date(e.starts_at).toISOString() }));
const marks = async () => (await service.from('occurrence_completions').select('occurrence_date').eq('class_id', classId)).data;
const say = async (page: Page, text: string) => {
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill(text);
  await page.getByLabel('Quick add').press('Enter');
};
const strokeStart = (page: Page) => page.evaluate(() => new Promise<{ x: number; y: number }>((resolve) => {
  new MutationObserver((_, watcher) => {
    const path = document.querySelector('.fly-stroke .lead')?.getAttribute('d')?.match(/^M([\d.]+) ([\d.]+)/);
    if (!path) return;
    watcher.disconnect();
    resolve({ x: Number(path[1]), y: Number(path[2]) });
  }).observe(document.body, { childList: true });
}));

test.beforeEach(async () => {
  await startClean();
  await clean();
  const { data } = await service.from('classes')
    .insert({ user_id: DEV_USER_ID, semester_id: SEMESTER_ID, name: NAME, color: '#0d9488', start_date: addDays(today, -30), end_date: addDays(today, 60) }).select('id').single().throwOnError();
  classId = data!.id;
  await service.from('class_patterns').insert({ user_id: DEV_USER_ID, class_id: classId, weekdays: [3], start_time: '09:00', end_time: '10:05' }).throwOnError();
});
test.afterEach(clean);

test('quick add: moves one class meeting, and Undo puts it back', async ({ page }) => {
  await signIn(page);
  const view = phone(page) ? 'month' : 'week';
  await page.goto(`/?view=${view}&date=${wednesday}`);
  const old = page.locator(`[data-item-key="class:${classId}:${at(wednesday, '09:00')}"]`).filter({ visible: true });
  await expect(old.first()).toBeVisible();
  const start = strokeStart(page);
  await say(page, `move marsupial studies ${said(wednesday)} to ${said(thursday)} at 11am`);
  const leaves = await start;
  const toast = page.locator('.toast');
  await expect(toast.locator('.link')).toContainText(/Moved WOMB\s9341 .*9am to .*11am–12:05pm/);
  const undo = toast.getByRole('button', { name: 'Undo' });
  await undo.focus();
  if (!phone(page)) {
    const box = (await old.first().boundingBox())!;
    expect(leaves.x).toBeGreaterThan(box.x);
    expect(leaves.x).toBeLessThan(box.x + box.width);
  }
  await expect(old.first()).toHaveClass(/done/);
  expect(await toast.locator('.moved-note').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(await moved()).toEqual([{ starts_at: at(thursday, '11:00'), duration_minutes: 65, color: '#0d9488' }]);
  expect(await marks()).toEqual([{ occurrence_date: wednesday }]);
  await proofShot(page, 'moved-one-meeting');
  await undo.click();
  await expect.poll(moved).toEqual([]);
  await expect.poll(marks).toEqual([]);
  await expect(toast).toHaveCount(0);
  await expect(old.first()).not.toHaveClass(/done/);
  await proofShot(page, 'moved-one-meeting-undone');
});

test('quick add: a moved meeting is undone from its notification link', async ({ page }) => {
  await signIn(page);
  await page.goto(`/?view=day&date=${wednesday}`);
  await say(page, `push marsupial studies ${said(wednesday)} to 3pm`);
  await expect(page.locator('.toast .link')).toContainText('3–4:05pm');
  await expect(item(page, NAME)).toHaveCount(2);
  const { data } = await service.from('quick_add_batches').select('id').eq('user_id', DEV_USER_ID).single().throwOnError();
  await page.goto(`/?view=day&date=${wednesday}&undo=${data!.id}`);
  const undo = page.locator('.toast').getByRole('button', { name: 'Undo' });
  await expect(page.locator('.toast .moved-note')).toBeVisible();
  await undo.click();
  await expect.poll(moved).toEqual([]);
  await expect.poll(marks).toEqual([]);
});

test('quick add: moved off the day on screen, it comes from the + and its long times stay clear of Undo', async ({ page }) => {
  await signIn(page);
  if (phone(page)) await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/?view=day&date=${wednesday}`);
  await expect(item(page, NAME)).toBeVisible();
  const start = strokeStart(page);
  await say(page, `move marsupial studies ${said(wednesday)} to ${said(addDays(wednesday, 9))} at 12:45pm`);
  const leaves = await start;
  const plus = (await page.locator('.fab, .add-anything .plus').filter({ visible: true }).boundingBox())!;
  expect(Math.abs(leaves.x - plus.x - plus.width / 2)).toBeLessThan(3);
  expect(Math.abs(leaves.y - plus.y - plus.height / 2)).toBeLessThan(3);
  const undo = page.locator('.toast').getByRole('button', { name: 'Undo' });
  await undo.focus();
  const right = Math.max(...await page.locator('.moved-slip').evaluateAll((slips) => slips.map((s) => s.getBoundingClientRect().right)));
  expect(right).toBeLessThanOrEqual((await undo.boundingBox())!.x);
  await proofShot(page, 'moved-to-another-day');
});

test('quick add: moving a whole series changes nothing and says so', async ({ page }) => {
  await signIn(page);
  await say(page, 'move marsupial studies to 8am every week');
  await expect(page.getByRole('alert')).toHaveText('Quick add moves one class at a time, so nothing was changed.');
  await proofShot(page, 'move-every-week-refused');
  expect(await moved()).toEqual([]);
});
