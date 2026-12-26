import { expect, test } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { CS_ID, DEV_USER_ID, NY, phone, proofShot, SEMESTER_ID, service, signIn, startClean } from './helpers';

const NAME = 'GRAD 2000 E2E Grades';
const WEIGHTS = { assignment: 40, quiz: 10, exam: 50, project: 0 };

test.beforeEach(startClean);

const cleanUp = async () => {
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).eq('class_id', CS_ID).eq('title', 'Reading quiz').throwOnError();
  await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME).throwOnError();
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID).throwOnError();
};

async function seedClass() {
  await cleanUp();
  const today = todayIn(NY);
  const user_id = DEV_USER_ID;
  const cls = (await service.from('classes').insert({
    user_id, semester_id: SEMESTER_ID, name: NAME, teacher: 'Dr. Ada Rivera', location: 'Snell 108', color: '#2563eb',
    start_date: addDays(today, -30), end_date: addDays(today, 90),
  }).select('id').single().throwOnError()).data!;
  await service.from('class_patterns').insert({ user_id, class_id: cls.id, weekdays: [1, 3], start_time: '14:00', end_time: '15:15' }).throwOnError();
  const work = (title: string, kind: string, days: number, is_completed = false) => ({
    user_id, class_id: cls.id, kind, title, due_at: zonedToUtc(addDays(today, days), '23:59', NY).toISOString(),
    is_completed, completed_at: is_completed ? new Date().toISOString() : null,
  });
  await service.from('coursework').insert([
    work('Homework 1', 'assignment', -10, true),
    work('Homework 2', 'assignment', 2),
    work('Reading quiz', 'quiz', 3),
    work('Midterm', 'exam', 20),
    work('Final exam', 'exam', 60),
  ]).throwOnError();
  return cls.id;
}

test('a class grade: weights, scores, and what is needed to finish', async ({ page, context }) => {
  const classId = await seedClass();
  const weights = async () => (await service.from('classes').select('grade_weights').eq('id', classId).single().throwOnError()).data!.grade_weights;
  const stored = async (title: string) => (await service.from('coursework').select('score, is_completed').eq('class_id', classId).eq('title', title).single().throwOnError()).data!;
  const noOverflow = async () => {
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 700 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.setViewportSize(size);
  };
  try {
    await signIn(page);
    await page.goto(`/classes/${classId}`);
    const work = page.getByRole('region', { name: 'Coursework' });
    const sheet = page.getByRole('dialog');
    const start = page.getByRole('button', { name: 'Track your grade' });
    await expect(start).toBeVisible();
    await work.getByRole('button', { name: /Homework 2/ }).click();
    await expect(sheet.getByRole('button', { name: 'Mark done' })).toBeVisible();
    await expect(sheet.getByLabel('Score')).toHaveCount(0);
    await sheet.press('Escape');
    await proofShot(page, 'grade-off');

    await start.click();
    await sheet.getByLabel('Assignments').fill('40');
    await sheet.getByLabel('Quizzes').fill('10');
    await sheet.getByLabel('Exams').fill('40');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet.getByRole('alert')).toHaveText('These add up to 90. They need to reach 100.');
    await proofShot(page, 'grade-weights');
    expect(await weights()).toBeNull();
    await sheet.getByLabel('Exams').fill('50');
    const refetch = Promise.withResolvers<void>();
    await page.route('**/rest/v1/classes?select=*', async (route) => (await refetch.promise, route.continue()));
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect.poll(weights).toEqual(WEIGHTS);
    await page.waitForTimeout(300);
    await expect(sheet).toBeVisible();
    refetch.resolve();
    await expect(sheet).toHaveCount(0);
    await page.unroute('**/rest/v1/classes?select=*');

    const grade = page.getByRole('region', { name: 'Grade' });
    await expect(grade).toBeFocused();
    await expect(grade).toContainText('No scores yet.');
    await expect(grade.locator('.grade-need')).toHaveText('You need 90% on what’s left.');

    await work.getByRole('button', { name: /Homework 2/ }).click();
    await sheet.getByLabel('Score').fill('250');
    await sheet.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(sheet.getByRole('status')).toHaveText('Use a score from 0 to 200, with two decimals at most.');
    if (phone(page)) {
      await sheet.getByLabel('Score').fill('');
      for (const digit of ['9', '2']) await page.locator(`.phone-keys [data-ch="${digit}"]`).tap();
      await expect(sheet.getByLabel('Score')).toHaveValue('92');
      await proofShot(page, 'grade-score-keys');
    } else await sheet.getByLabel('Score').fill('92');
    await sheet.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(sheet.getByRole('status')).toHaveText('Saved');
    expect(await stored('Homework 2')).toEqual({ score: 92, is_completed: false });
    await proofShot(page, 'grade-score-sheet');
    await sheet.getByLabel('Score').fill('');
    await sheet.press('Escape');
    await expect.poll(async () => (await stored('Homework 2')).score).toBeNull();
    await work.getByRole('button', { name: /Homework 2/ }).click();
    await sheet.getByLabel('Score').fill('92');
    if (phone(page)) await sheet.locator('.item-title').click();
    else await sheet.getByRole('button', { name: 'Close' }).click();
    await expect.poll(async () => (await stored('Homework 2')).score).toBe(92);
    if (phone(page)) await sheet.press('Escape');
    await expect(work.getByRole('button', { name: /Homework 2.*Score 92%/ })).toBeVisible();

    await work.getByRole('button', { name: /Reading quiz/ }).click();
    await sheet.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Score (%)').fill('999');
    await page.getByRole('combobox', { name: 'Class' }).selectOption(CS_ID);
    await expect(page.getByLabel('Score (%)')).toHaveCount(0);
    await page.getByRole('button', { name: 'Save' }).click();
    const moved = () => service.from('coursework').select('id, class_id, score').eq('user_id', DEV_USER_ID).eq('title', 'Reading quiz').in('class_id', [classId, CS_ID]).single().throwOnError();
    await expect.poll(async () => (await moved()).data).toMatchObject({ class_id: CS_ID, score: null });
    const quizId = (await moved()).data!.id;
    await service.from('coursework').update({ class_id: classId }).eq('id', quizId).throwOnError();
    await page.goto(`/coursework/${quizId}`);
    await page.getByLabel('Score (%)').fill('85');
    await proofShot(page, 'grade-score-form');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(async () => await stored('Reading quiz')).toEqual({ score: 85, is_completed: false });

    await page.goto(`/classes/${classId}`);
    await expect(grade).toContainText('90.6% so far');
    await expect(grade.locator('.grade-need')).toHaveText('You need 90.2% on what’s left.');
    await proofShot(page, 'grade-so-far');
    await noOverflow();
    for (let i = 0; i < 7; i++) await grade.getByRole('button', { name: 'Raise goal' }).click();
    await expect(grade.locator('.grade-need')).toHaveText('You’d need 100.2%, so 97 is out of reach without extra credit.');
    await proofShot(page, 'grade-out-of-reach');

    await service.from('profiles').update({ theme: 'dark' }).eq('user_id', DEV_USER_ID).throwOnError();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(grade).toContainText('90.6% so far');
    await proofShot(page, 'grade-dark');
    await work.getByRole('button', { name: /Homework 2/ }).click();
    await expect(sheet.getByLabel('Score')).toHaveValue('92');
    await proofShot(page, 'grade-score-sheet-dark');
    await context.setOffline(true);
    await expect(sheet.getByLabel('Score')).toBeDisabled();
    await context.setOffline(false);
    await expect(sheet.getByLabel('Score')).toBeEnabled();
    await sheet.press('Escape');

    for (const [title, score] of [['Homework 1', 90], ['Midterm', 88], ['Final exam', 95]] as const) {
      await service.from('coursework').update({ score }).eq('class_id', classId).eq('title', title).throwOnError();
    }
    await page.reload();
    await expect(grade).toContainText('90.7% so far');
    await expect(grade).not.toContainText('Final');
    await expect(grade.getByRole('button', { name: 'Raise goal' })).toHaveCount(0);
    await service.from('classes').update({ end_date: addDays(todayIn(NY), -1) }).eq('id', classId).throwOnError();
    await page.reload();
    await expect(grade).toContainText('Final grade 90.7%');
    await expect(grade.getByRole('button', { name: 'Raise goal' })).toHaveCount(0);
    await page.getByRole('button', { name: /^Done/ }).click();
    await expect(work.getByRole('button', { name: /Homework 1.*Score 90%/ })).toBeVisible();
    await proofShot(page, 'grade-final-dark');
    await noOverflow();

    await grade.getByRole('button', { name: 'Edit grade weights' }).click();
    for (const name of ['Assignments', 'Quizzes', 'Exams']) await sheet.getByLabel(name).fill('');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(start).toBeFocused();
    await expect(work.getByText('90%')).toHaveCount(0);
    expect(await weights()).toBeNull();
    expect((await stored('Homework 1')).score).toBe(90);
  } finally {
    await context.setOffline(false);
    await cleanUp();
  }
});

test('a class grade: a typed score is never lost', async ({ page, context }) => {
  const classId = await seedClass();
  await service.from('classes').update({ grade_weights: WEIGHTS }).eq('id', classId).throwOnError();
  const score = async () => (await service.from('coursework').select('score').eq('class_id', classId).eq('title', 'Homework 2').single().throwOnError()).data!.score;
  const writes = '**/rest/v1/coursework?id=eq.*';
  try {
    await signIn(page);
    await page.goto(`/classes/${classId}`);
    const work = page.getByRole('region', { name: 'Coursework' });
    const sheet = page.getByRole('dialog');
    const toast = page.locator('.toast');
    const field = sheet.getByLabel('Score');
    const open = () => work.getByRole('button', { name: /Homework 2/ }).click();
    const close = async () => {
      if (phone(page)) await sheet.press('Escape');
      else await sheet.getByRole('button', { name: 'Close' }).click();
      await expect(sheet).toHaveCount(0);
    };

    await open();
    await field.fill('91.67');
    await close();
    await expect.poll(score).toBe(91.67);

    await open();
    await field.fill('18/20');
    await close();
    await expect(toast).toContainText('Couldn’t save the score. Use a score from 0 to 200, with two decimals at most.');
    await toast.hover();
    await proofShot(page, 'grade-score-refused');
    await page.mouse.move(0, 0);
    expect(await score()).toBe(91.67);

    await page.route(writes, (route) => route.fulfill({ status: 500, json: { message: 'unavailable' } }));
    await open();
    await field.fill('70');
    await close();
    await expect(toast).toContainText('Couldn’t save the score. Check your connection.');
    expect(await score()).toBe(91.67);
    await page.unroute(writes);

    await open();
    await field.fill('71');
    await context.setOffline(true);
    await expect(field).toBeDisabled();
    await close();
    await expect(toast).toContainText('Couldn’t save the score. You’re offline.');
    await context.setOffline(false);
    expect(await score()).toBe(91.67);

    await page.reload();
    const first = Promise.withResolvers<void>();
    let patches = 0;
    await page.route(writes, async (route) => {
      if (route.request().method() !== 'PATCH' || patches++) return route.continue();
      await first.promise;
      await route.fulfill({ status: 500, json: { message: 'unavailable' } });
    });
    await open();
    await field.fill('92');
    await field.press('Enter');
    await field.fill('95');
    await field.press('Enter');
    first.resolve();
    await expect.poll(score).toBe(95);
    await field.fill('');
    await field.press('Enter');
    await expect.poll(score).toBeNull();
    await expect(sheet.getByRole('status')).toHaveText('Saved');
    await page.unroute(writes);

    const slow = Promise.withResolvers<void>();
    await page.route(writes, async (route) => {
      if (route.request().method() === 'PATCH') await slow.promise;
      await route.continue();
    });
    await field.fill('80');
    await field.press('Enter');
    if (phone(page)) await expect(field).not.toBeFocused();
    await field.fill('81');
    slow.resolve();
    await expect.poll(score).toBe(80);
    await page.waitForTimeout(300);
    await expect(sheet.getByText('Saved')).toHaveCount(0);
    await page.unroute(writes);

    const edit = Promise.withResolvers<void>();
    await page.route(writes, async (route) => {
      if (route.request().method() === 'PATCH') await edit.promise;
      await route.continue();
    });
    await field.fill('82.5');
    await sheet.getByRole('button', { name: 'Edit' }).click();
    await page.waitForTimeout(500);
    edit.resolve();
    await expect(page.getByLabel('Score (%)')).toHaveValue('82.5');
  } finally {
    await context.setOffline(false);
    await cleanUp();
  }
});
