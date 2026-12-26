import { expect, test } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { cleanWork, DEV_USER_ID, item, MATH_ID, NY, service, signIn, startClean, WORK } from './helpers';

test.beforeEach(startClean);

test('a quiz in class takes the class’s place; deleting it brings the class back', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await cleanWork();
  // The next day MATH 2331 meets (Mon/Wed/Thu 10:30–11:35); the quiz says 10:40, a time inside class.
  let day = addDays(todayIn(NY), 1);
  while (![1, 3, 4].includes(weekdayOf(day))) day = addDays(day, 1);
  const { data: inserted } = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: MATH_ID, kind: 'quiz', title: `${WORK} quiz`, due_at: zonedToUtc(day, '10:40', NY).toISOString(), source: 'manual' }).select('id').single();
  // Phone month: the quiz is an exam-or-quiz diamond, not the class's bar.
  const phone = (page.viewportSize()?.width ?? 0) < 760;
  const cell = page.locator(`.month [data-date="${day}"]`);
  try {
    await signIn(page);
    if (phone) {
      await page.goto(`/?view=month&date=${day}`);
      await expect(cell.locator(`.diamond[data-item-id="${inserted!.id}"]`)).toBeVisible();
      await expect(cell.locator(`.bar[data-item-id="${MATH_ID}"]`)).toHaveCount(0);
      await expect(cell).toHaveAttribute('aria-label', /1 exam or quiz/);
    }
    await page.goto(`/?view=day&date=${day}`);
    const slot = /10:30am.*11:35am/;
    const quiz = item(page, `${WORK} quiz`);
    await expect(quiz).toContainText(slot);
    await expect(item(page, 'MATH 2331')).toHaveCount(0);
    await expect(item(page, 'CS 3500').first()).toBeVisible();

    await quiz.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: /Delete quiz/ }).click();
    await expect(page).not.toHaveURL(/\/coursework\//);
    await page.goto(`/?view=day&date=${day}`);
    await expect(item(page, 'MATH 2331')).toContainText(slot);
    await expect(item(page, `${WORK} quiz`)).toHaveCount(0);
    if (phone) {
      await page.goto(`/?view=month&date=${day}`);
      await expect(cell.locator(`.bar[data-item-id="${MATH_ID}"]`)).toBeVisible();
      await expect(cell.locator(`.diamond[data-item-id="${inserted!.id}"]`)).toHaveCount(0);
    }
  } finally {
    await cleanWork();
  }
});

test('manual exam or quiz: pick a class meeting, or start from the class on the calendar', async ({ page }) => {
  await cleanWork();
  let day = todayIn(NY);
  while (![1, 3, 4].includes(weekdayOf(day))) day = addDays(day, 1);
  const stored = async (title: string) => (await service.from('coursework').select('due_at, duration_minutes').eq('user_id', DEV_USER_ID).eq('title', title).single()).data!;
  try {
    await signIn(page);
    // On a class day, an exam's untouched time is the class's.
    await page.goto(`/coursework/new?class=${MATH_ID}&date=${day}`);
    await page.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Exam' }).click();
    await expect(page.getByLabel('Start time')).toHaveValue('10:30');
    // Clearing the date (or typing half of it) leaves the form standing.
    await page.getByLabel('Exam date').fill('');
    await expect(page.getByRole('heading', { level: 1, name: 'New coursework' })).toBeVisible();
    await page.getByLabel('Exam date').fill(day);
    await page.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Assignment' }).click();
    await expect(page.getByLabel('Due time')).toHaveValue('23:59');

    // The form: a quiz for MATH 2331, then the first of its coming meetings.
    await page.goto(`/coursework/new?class=${MATH_ID}`);
    await page.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Quiz' }).click();
    const meetings = page.getByRole('group', { name: 'In place of class' });
    await meetings.getByRole('button').first().click();
    await expect(meetings.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Due time')).toHaveValue('10:30');
    await page.getByLabel('Title').fill(`${WORK} quiz`);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).not.toHaveURL(/\/coursework\//);
    expect(new Date((await stored(`${WORK} quiz`)).due_at).getTime()).toBe(zonedToUtc(day, '10:30', NY).getTime());
    await page.goto(`/?view=day&date=${day}`);
    await expect(item(page, `${WORK} quiz`)).toContainText(/10:30am.*11:35am/);
    await expect(item(page, 'MATH 2331')).toHaveCount(0);
    await cleanWork();

    // The calendar: the class's sheet opens the form with that meeting picked; a time typed inside class still takes it.
    await page.reload();
    await item(page, 'MATH 2331').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Exam or quiz' }).click();
    await expect(page.getByRole('group', { name: 'Type' }).getByRole('button', { name: 'Exam' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Start time')).toHaveValue('10:30');
    await expect(page.getByLabel('Length (minutes)')).toHaveValue('65');
    await page.getByLabel('Title').fill(`${WORK} exam`);
    await page.getByLabel('Start time').fill('10:40');
    await expect(page.getByRole('group', { name: 'In place of class' }).getByRole('button', { pressed: true })).toHaveCount(1);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).not.toHaveURL(/\/coursework\//);
    const exam = await stored(`${WORK} exam`);
    expect([new Date(exam.due_at).getTime(), exam.duration_minutes]).toEqual([zonedToUtc(day, '10:30', NY).getTime(), 65]);
  } finally {
    await cleanWork();
  }
});
