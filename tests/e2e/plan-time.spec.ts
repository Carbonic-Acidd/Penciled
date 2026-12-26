import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, utcToZoned, zonedToUtc } from '../../shared/time';
import { cleanWork, CS_ID, DEV_USER_ID, NY, proofShot, service, signIn, startClean, TITLE, WORK } from './helpers';

const planned = async () =>
  (await service.from('events').select('title, starts_at, duration_minutes, color, source, repeat, is_completed').eq('user_id', DEV_USER_ID).like('title', `%${WORK}`).order('starts_at')).data!;
const cleanPlanned = () => service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `%${WORK}`);
const addWork = async (kind: string, date: string, time: string) =>
  (await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: CS_ID, kind, title: WORK, due_at: zonedToUtc(date, time, NY).toISOString(), source: 'manual' }).select('id').single()).data!.id;
const block = (date: string, time: string, minutes: number) =>
  ({ user_id: DEV_USER_ID, title: `${TITLE} block`, starts_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes: minutes, source: 'manual' });
const examTomorrow = async () => {
  const today = todayIn(NY);
  const tomorrow = addDays(today, 1);
  await addWork('exam', tomorrow, '20:00');
  await service.from('events').insert([block(today, '00:00', 1439), block(tomorrow, '00:00', 16 * 60 + 45), block(tomorrow, '18:45', 314)]);
  return tomorrow;
};
const openPlan = async (page: Page) => {
  await page.getByRole('region', { name: 'Coursework' }).getByRole('button', { name: new RegExp(WORK) }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Plan time' }).click();
};
const theme = (value: string) => service.from('profiles').update({ theme: value }).eq('user_id', DEV_USER_ID);

test.beforeEach(async () => {
  await startClean();
  await cleanWork();
  await cleanPlanned();
});
test.afterEach(async () => {
  await cleanWork();
  await cleanPlanned();
  await startClean();
  await theme('light');
});

test('plan time pencils sessions in before the due date, and Undo takes exactly those back', async ({ page }) => {
  const due = addDays(todayIn(NY), 6);
  const id = await addWork('assignment', due, '23:59');
  await service.from('events').insert(block(todayIn(NY), '00:00', 1439));
  const { data: cls } = await service.from('classes').select('color').eq('id', CS_ID).single();
  await signIn(page);
  await page.goto(`/?view=month&date=${due}&open=coursework:${id}`);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: 'Plan time' })).toBeVisible();
  await proofShot(page, 'plan-time-item');
  await sheet.getByRole('button', { name: 'Plan time' }).click();
  await expect(sheet.getByRole('heading', { name: 'Plan time' })).toBeVisible();
  const rows = sheet.getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await sheet.getByRole('button', { name: 'More time' }).click();
  await expect(sheet.locator('output')).toHaveText('2.5 hours');
  for (let i = 0; i < 7; i++) await sheet.getByRole('button', { name: 'More time' }).click();
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toHaveText(/^\w{3} \w{3} \d+, .+ to .+[ap]m$/);
  await proofShot(page, 'plan-time-sheet');
  await rows.first().getByRole('button', { name: /^Remove/ }).click();
  await expect(rows).toHaveCount(3);
  expect(await planned()).toEqual([]);

  await sheet.getByRole('button', { name: 'Pencil in 3 sessions' }).click();
  await expect(sheet).toHaveCount(0);
  const toast = page.locator('.toast', { hasText: 'Penciled in 3 sessions' });
  await expect(toast).toBeVisible();
  const stored = await planned();
  expect(stored).toHaveLength(3);
  for (const e of stored) {
    expect(e).toMatchObject({ title: `Work on ${WORK}`, color: cls!.color, source: 'manual', repeat: 'once', is_completed: false });
    expect([60, 90]).toContain(e.duration_minutes);
    const start = utcToZoned(new Date(e.starts_at), NY);
    expect(start.time >= '09:00' && start.time <= '21:00').toBe(true);
    expect(start.date <= due).toBe(true);
  }
  await toast.hover();
  await proofShot(page, 'plan-time-toast');

  await page.goto(`/?view=month&date=${due}&open=coursework:${id}`);
  await sheet.getByRole('button', { name: 'Plan time' }).click();
  const hours = stored.reduce((sum, e) => sum + e.duration_minutes, 0) / 60;
  await expect(sheet.getByText(`You already have ${hours} hours planned.`)).toBeVisible();
  await expect(rows).toHaveCount(2);
  await sheet.getByRole('button', { name: 'Pencil in 2 sessions' }).click();
  await expect.poll(async () => (await planned()).length).toBe(5);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(planned).toEqual(stored);
});

test('plan time from the class page says when only part of it fits', async ({ page }) => {
  const tomorrow = await examTomorrow();
  await theme('dark');
  await signIn(page);
  await page.goto(`/classes/${CS_ID}`);
  await openPlan(page);
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('output')).toHaveText('6 hours');
  await expect(sheet.getByText('Only 1.5 of 6 hours fit before it’s due.')).toBeVisible();
  await expect(sheet.getByRole('listitem')).toHaveText([/, 5 to 6:30pm$/]);
  await proofShot(page, 'plan-time-partial-dark');
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.querySelector('.modal')!.scrollWidth <= document.querySelector('.modal')!.clientWidth)).toBe(true);
  await page.setViewportSize(test.info().project.use.viewport!);
  await sheet.getByRole('button', { name: 'Pencil in 1 session' }).click();
  await expect(page.locator('.toast', { hasText: 'Penciled in 1 session' })).toBeVisible();
  expect(await planned()).toMatchObject([{ title: `Study for ${WORK}`, starts_at: zonedToUtc(tomorrow, '17:00', NY).toISOString().replace('.000Z', '+00:00'), duration_minutes: 90 }]);
});

test('plan time never writes a time that has passed, and Back closes the sheet', async ({ page }) => {
  const tomorrow = await examTomorrow();
  await signIn(page);
  await page.goto('/classes');
  await page.locator(`a[href="/classes/${CS_ID}"]`).first().click();
  await openPlan(page);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('listitem')).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/classes$/);
  await expect(sheet).toHaveCount(0);

  await page.goForward();
  await openPlan(page);
  await expect(sheet.getByRole('listitem')).toHaveCount(1);
  await page.clock.setFixedTime(zonedToUtc(tomorrow, '17:30', NY));
  await sheet.getByRole('button', { name: 'Pencil in 1 session' }).click();
  await expect(sheet.getByText('Some of those times have passed. Check the new ones.')).toBeVisible();
  await expect(sheet.getByText('No time fits before it’s due.')).toBeVisible();
  expect(await planned()).toEqual([]);
});
