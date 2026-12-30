import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { formatDate } from '../../src/lib/format';
import { cleanWork, CS_ID, DEV_USER_ID, NY, proofShot, service, signIn, startClean, WORK } from './helpers';

const today = todayIn(NY);
const sunday = addDays(today, -weekdayOf(today));
const at = (date: string, time: string) => zonedToUtc(date, time, NY).toISOString();
const ESSAY = `${WORK} essay`;
const LAB = `${WORK} lab`;
const from = addDays(sunday, 15);
const to = addDays(sunday, 11);
const work = (page: Page) => page.getByRole('region', { name: 'Coursework' });
const row = (page: Page, title: string) => work(page).getByRole('button', { name: new RegExp(title) });
const group = (page: Page, name: string) => work(page).locator('.work-group', { has: page.getByRole('heading', { name }) });
const sheet = (page: Page) => page.getByRole('dialog');
const day = (page: Page, date: string) => sheet(page).getByRole('group', { name: 'Move to' }).getByRole('button', { name: formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' }) });
const stored = async (title: string) => {
  const { data } = await service.from('coursework').select('due_at, duration_minutes, is_edited').eq('user_id', DEV_USER_ID).eq('title', title).single().throwOnError();
  return [new Date(data!.due_at).toISOString(), data!.duration_minutes, data!.is_edited];
};

async function openMove(page: Page, title: string) {
  await row(page, title).click();
  await sheet(page).getByRole('button', { name: 'Move', exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await startClean();
  await cleanWork();
  const base = { user_id: DEV_USER_ID, class_id: CS_ID };
  await service.from('coursework').insert([
    { ...base, kind: 'assignment', title: ESSAY, due_at: at(from, '23:59') },
    { ...base, kind: 'assignment', title: LAB, due_at: at(addDays(sunday, 12), '17:00') },
    { ...base, kind: 'exam', title: `${WORK} midterm`, due_at: at(addDays(sunday, 8), '11:45'), duration_minutes: 100 },
  ]).throwOnError();
  await signIn(page);
  await page.goto(`/classes/${CS_ID}`);
  await expect(row(page, ESSAY)).toBeVisible();
});
test.afterEach(async () => {
  await cleanWork();
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
});

test('class page: a due date moves in the sheet, the row goes to its new week, and Undo puts it back', async ({ page }) => {
  await expect(group(page, 'Later')).toContainText(ESSAY);
  await openMove(page, ESSAY);
  await expect(day(page, from)).toBeDisabled();
  await proofShot(page, 'move-1-days');
  await sheet(page).getByRole('button', { name: 'Earlier weeks' }).click();
  await day(page, to).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/classes/${CS_ID}`));
  await expect(group(page, 'Next week')).toContainText(ESSAY);
  await expect(group(page, 'Later').filter({ hasText: ESSAY })).toHaveCount(0);
  await expect(row(page, ESSAY)).toBeFocused();
  const toast = page.locator('.toast');
  await expect(toast).toContainText(`Moved to ${formatDate(to)}, 11:59pm`);
  expect(await stored(ESSAY)).toEqual([at(to, '23:59'), null, true]);
  await toast.hover();
  await proofShot(page, 'move-2-moved');
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(group(page, 'Later')).toContainText(ESSAY);
  await expect.poll(() => stored(ESSAY)).toEqual([at(from, '23:59'), null, false]);
});

test('class page: an exam held in class moves into that day’s class, and Undo restores its time', async ({ page }) => {
  await openMove(page, 'midterm');
  await day(page, addDays(sunday, 10)).click();
  await expect(page.locator('.toast')).toContainText('2:50pm');
  expect(await stored(`${WORK} midterm`)).toEqual([at(addDays(sunday, 10), '14:50'), 100, true]);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => stored(`${WORK} midterm`)).toEqual([at(addDays(sunday, 8), '11:45'), 100, false]);
});

test('class page: a move that can’t be saved goes back and says so, and offline Move is off', async ({ page, context }) => {
  await page.route('**/rest/v1/coursework?*', (r) => (r.request().method() === 'PATCH' ? r.fulfill({ status: 500, json: { message: 'no' } }) : r.fallback()));
  await openMove(page, LAB);
  await day(page, addDays(sunday, 13)).click();
  await expect(page.locator('.toast')).toContainText(`Couldn’t move ${LAB}`);
  await expect(row(page, LAB)).toContainText('Friday');
  await expect(page.locator('.toast').getByRole('button')).toHaveCount(0);
  await row(page, LAB).click();
  await context.setOffline(true);
  await expect(sheet(page).getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
});

test('class page: moving works in dark theme with reduced motion', async ({ page }) => {
  await service.from('profiles').update({ theme: 'dark' }).eq('user_id', DEV_USER_ID);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await openMove(page, LAB);
  await proofShot(page, 'move-3-dark');
  await day(page, addDays(sunday, 9)).click();
  await expect.poll(() => stored(LAB)).toEqual([at(addDays(sunday, 9), '17:00'), null, true]);
});
