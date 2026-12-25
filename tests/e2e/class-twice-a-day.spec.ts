import { expect, test } from '@playwright/test';
import { addDays, todayIn, weekdayOf } from '../../shared/time';
import { DEV_USER_ID, NY, openAddSheet, service, signIn, startClean } from './helpers';

test.beforeEach(startClean);

test('a class that meets twice a day: a quiz in the 3pm meeting takes only that one', async ({ page }) => {
  const NAME = 'E2E Twice Quiz Class';
  const day = addDays(todayIn(NY), 1);
  await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME);
  const { data: cls, error } = await service.from('classes')
    .insert({ user_id: DEV_USER_ID, semester_id: 'a0000000-0000-0000-0000-000000000001', name: NAME, start_date: addDays(day, -30), end_date: addDays(day, 30) })
    .select('id').single();
  if (error) throw error;
  await service.from('class_patterns').insert([
    { user_id: DEV_USER_ID, class_id: cls.id, weekdays: [weekdayOf(day)], start_time: '09:00', end_time: '10:00' },
    { user_id: DEV_USER_ID, class_id: cls.id, weekdays: [weekdayOf(day)], start_time: '15:00', end_time: '16:00' },
  ]);
  try {
    await signIn(page);
    await page.goto(`/?view=day&date=${day}`);
    const meetings = page.getByRole('button', { name: new RegExp(`${NAME}(?! quiz)`) });
    await expect(meetings).toHaveCount(2);
    await meetings.last().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Exam or quiz' }).click();
    // Both of that day's meetings are offered; the 3pm one is picked.
    const chips = page.getByRole('group', { name: 'In place of class' });
    await expect(chips.getByRole('button', { name: /, 9am$/ }).first()).toBeVisible();
    await expect(chips.getByRole('button', { pressed: true })).toHaveText(/, 3pm$/);
    await page.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Quiz' }).click();
    await page.getByLabel('Title').fill(`${NAME} quiz`);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).not.toHaveURL(/\/coursework\//);

    await page.goto(`/?view=day&date=${day}`);
    // The quiz's block, ending at 4pm (on a laptop, Due soon lists it too, as "… quiz Tomorrow, 3pm").
    await expect(page.getByRole('button', { name: new RegExp(`${NAME} quiz.* 4pm$`) })).toBeVisible();
    await expect(meetings).toHaveCount(1); // the 9am meeting
    // "Canceled tomorrow" now marks only the 9am meeting: the 3pm one is the quiz.
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(`${NAME} class canceled tomorrow`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast')).toContainText('Marked done');
    await expect.poll(async () => (await service.from('occurrence_completions').select('occurrence_time').eq('class_id', cls.id)).data).toEqual([{ occurrence_time: '09:00:00' }]);
  } finally {
    await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME);
  }
});

test('a class that meets twice a day: Mark done (the main button) marks only the meeting tapped', async ({ page }) => {
  const NAME = 'E2E Twice A Day';
  const day = addDays(todayIn(NY), 1);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME);
  const { data: cls, error } = await service.from('classes')
    .insert({ user_id: DEV_USER_ID, semester_id: 'a0000000-0000-0000-0000-000000000001', name: NAME, start_date: addDays(day, -30), end_date: addDays(day, 30) })
    .select('id').single();
  if (error) throw error;
  await service.from('class_patterns').insert([
    { user_id: DEV_USER_ID, class_id: cls.id, weekdays: [weekday], start_time: '09:00', end_time: '10:00' },
    { user_id: DEV_USER_ID, class_id: cls.id, weekdays: [weekday], start_time: '15:00', end_time: '16:00' },
  ]);
  try {
    await signIn(page);
    await page.goto(`/?view=day&date=${day}`);
    const meetings = page.getByRole('button', { name: new RegExp(NAME) });
    await expect(meetings).toHaveCount(2);
    await meetings.first().click();
    const sheet = page.getByRole('dialog');
    // Mark done is the main button; Open class is one of the smaller ones.
    await expect(sheet.locator('.done-btn.primary')).toHaveText(/Mark done/);
    await expect(sheet.locator('.secondary').getByRole('button', { name: 'Open class' })).toBeVisible();
    await sheet.locator('.done-btn').click();
    const done = page.getByRole('button', { name: new RegExp(`${NAME}.*done`) });
    await expect(done).toHaveCount(1);
    await expect(meetings).toHaveCount(2);

    // Quick add "canceled tomorrow" marks the rest of the day; its Undo takes back only that, not the 9am.
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(`${NAME} class canceled tomorrow`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(done).toHaveCount(2);
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    await expect(done).toHaveCount(1);
    const { data: rows } = await service.from('occurrence_completions').select('occurrence_time').eq('class_id', cls.id);
    expect(rows).toEqual([{ occurrence_time: '09:00:00' }]);

    // The 3pm meeting is still open.
    await meetings.last().click();
    await expect(sheet.locator('.done-btn')).toHaveText(/Mark done/);
    await sheet.getByRole('button', { name: 'Open class' }).click();
    await expect(page).toHaveURL(new RegExp(`/classes/${cls.id}$`));
  } finally {
    await service.from('classes').delete().eq('id', cls.id);
  }
});
