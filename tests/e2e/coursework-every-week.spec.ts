import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, utcToZoned, weekdayOf } from '../../shared/time';
import { formatDate } from '../../src/lib/format';
import { cleanWork, CS_ID, DEV_USER_ID, MATH_ID, NY, proofShot, service, signIn, startClean, WORK } from './helpers';

const first = addDays(todayIn(NY), 1);
const week = (n: number) => addDays(first, 7 * n);
const weeks = (page: Page) => page.getByRole('group', { name: 'Weeks it’s due' });
const weekButton = (page: Page, date: string) => weeks(page).getByRole('button', { name: new RegExp(formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })) });
const everyWeek = (page: Page) => page.getByRole('button', { name: 'Every week' });
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();
const stored = async () => {
  const { data } = await service.from('coursework').select('title, due_at, kind, class_id').eq('user_id', DEV_USER_ID).like('title', `${WORK}%`).order('due_at').throwOnError();
  return data!.map((w) => [w.title, utcToZoned(new Date(w.due_at), NY).date, utcToZoned(new Date(w.due_at), NY).time]);
};
async function openForm(page: Page, classId = CS_ID, date = first) {
  await signIn(page);
  await page.goto(`/coursework/new?class=${classId}&date=${date}`);
  await expect(page.getByRole('heading', { level: 1, name: 'New coursework' })).toBeVisible();
}

test.beforeEach(async () => {
  await startClean();
  await cleanWork();
  await service.from('classes').update({ end_date: week(5) }).in('id', [CS_ID, MATH_ID]).throwOnError();
});
test.afterEach(async () => {
  await cleanWork();
  await service.from('classes').update({ end_date: addDays(todayIn(NY), 40) }).in('id', [CS_ID, MATH_ID]);
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
});

test('coursework every week: one save adds each week, numbered past a skipped one, and Undo removes them all', async ({ page }) => {
  await openForm(page);
  await page.getByLabel('Title').fill(`${WORK} 3`);
  await expect(weeks(page)).toHaveCount(0);
  await everyWeek(page).click();
  await expect(weeks(page).getByRole('button')).toHaveCount(6);
  await expect(page.getByRole('status').filter({ hasText: '6 due' })).toContainText(`${WORK} 3 to ${WORK} 8`);
  await weekButton(page, week(2)).click();
  await expect(weekButton(page, week(2))).toHaveAttribute('aria-pressed', 'false');
  await expect(weekButton(page, week(3))).toContainText('5');
  await proofShot(page, 'weekly-1-skipped');
  await save(page);
  await expect(page).toHaveURL(new RegExp(`date=${first}`));
  await expect(page.locator('.toast')).toContainText(`Added ${WORK} 3 and 4 more, one a week`);
  await page.locator('.toast').hover();
  await proofShot(page, 'weekly-2-added');
  expect(await stored()).toEqual([
    [`${WORK} 3`, first, '23:59'], [`${WORK} 4`, week(1), '23:59'], [`${WORK} 5`, week(3), '23:59'],
    [`${WORK} 6`, week(4), '23:59'], [`${WORK} 7`, week(5), '23:59'],
  ]);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(stored).toEqual([]);
});

test('coursework every week: a title with no number repeats, and turning it off saves one', async ({ page }) => {
  await openForm(page);
  await page.getByLabel('Title').fill(WORK);
  await everyWeek(page).click();
  await expect(page.getByText('End the title with a number to count up.')).toBeVisible();
  await everyWeek(page).click();
  await save(page);
  await expect(page).not.toHaveURL(/\/coursework\//);
  expect(await stored()).toEqual([[WORK, first, '23:59']]);
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('coursework every week: skipping every week is refused, and a failed save can be tried again', async ({ page }) => {
  await openForm(page);
  await page.getByLabel('Title').fill(`${WORK} 1`);
  await everyWeek(page).click();
  for (const button of await weeks(page).getByRole('button').all()) await button.click();
  await save(page);
  await expect(page.getByRole('alert')).toHaveText('Keep at least one week.');
  await weekButton(page, first).click();
  await weekButton(page, week(1)).click();
  await page.route('**/rest/v1/coursework*', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 500, json: { message: 'no' } }) : r.fallback()));
  await save(page);
  await expect(page.getByRole('alert')).toContainText('Couldn’t save it');
  expect(await stored()).toEqual([]);
  await page.unroute('**/rest/v1/coursework*');
  await save(page);
  await expect(page).not.toHaveURL(/\/coursework\//);
  expect((await stored()).map(([title]) => title)).toEqual([`${WORK} 1`, `${WORK} 2`]);
});

test('coursework every week: a weekly quiz takes the class each week, in dark theme', async ({ page }) => {
  let day = first;
  while (![1, 3, 4].includes(weekdayOf(day))) day = addDays(day, 1);
  await service.from('profiles').update({ theme: 'dark' }).eq('user_id', DEV_USER_ID);
  await openForm(page, MATH_ID, day);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Quiz' }).click();
  await page.getByLabel('Title').fill(`${WORK} quiz 1`);
  await everyWeek(page).click();
  await weeks(page).getByRole('button').nth(1).click();
  await proofShot(page, 'weekly-3-dark');
  await page.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Exam' }).click();
  await expect(everyWeek(page)).toHaveCount(0);
  await page.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Quiz' }).click();
  await save(page);
  await expect(page).not.toHaveURL(/\/coursework\//);
  const quizzes = await stored();
  expect(quizzes.length).toBeGreaterThan(2);
  expect(new Set(quizzes.map(([, , time]) => time))).toEqual(new Set(['10:30']));
  expect(quizzes[1][1]).toBe(addDays(day, 14));
  expect(quizzes[0][1]).toBe(day);
});
