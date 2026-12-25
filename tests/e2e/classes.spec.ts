import { expect, test } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { cleanWork, DEV_USER_ID, firstClassId, NY, service, signIn, startClean, WORK } from './helpers';

test.beforeEach(startClean);

test('classes page and class page: notebooks, then to-do and done work apart', async ({ page }) => {
  await cleanWork();
  const classId = await firstClassId();
  const soon = zonedToUtc(addDays(todayIn(NY), 3), '23:59', NY).toISOString();
  await service.from('coursework').insert([
    { user_id: DEV_USER_ID, class_id: classId, kind: 'assignment', title: `${WORK} open`, due_at: soon, source: 'manual', is_completed: false, completed_at: null },
    { user_id: DEV_USER_ID, class_id: classId, kind: 'quiz', title: `${WORK} finished`, due_at: soon, source: 'manual', is_completed: true, completed_at: new Date().toISOString() },
  ]);
  try {
    await signIn(page);
    await page.goto('/classes');
    // The class's notebook lists its open work, not the finished work, and opens the class.
    const notebook = page.locator(`a.notebook[href="/classes/${classId}"]`);
    await expect(notebook.getByText(`${WORK} open`)).toBeVisible();
    await expect(notebook.getByText(`${WORK} finished`)).toHaveCount(0);
    await notebook.click();
    await expect(page).toHaveURL(new RegExp(`/classes/${classId}$`));
    const work = page.getByRole('region', { name: 'Coursework' });
    await expect(work.getByRole('heading', { name: /^(This|Next) week$/ }).first()).toBeVisible();
    await expect(work.getByText(`${WORK} open`)).toBeVisible();
    await expect(work.getByText(`${WORK} finished`)).toHaveCount(0);
    await page.getByRole('button', { name: /^Done/ }).click();
    await expect(page).toHaveURL(/show=done/); // Back from an item returns to Done
    await expect(work.getByText(`${WORK} finished`)).toBeVisible();
    await expect(work.getByText(`${WORK} open`)).toHaveCount(0);
    // Clicking work opens the same kind of sheet as the calendar: mark done or not done, or edit.
    await work.getByRole('button', { name: new RegExp(`${WORK} finished`) }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Edit' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Mark not done' }).click();
    await expect(work.getByText(`${WORK} finished`)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Edit class' })).toBeVisible();
  } finally {
    await cleanWork();
  }
});

test('classes page: the semester header is one compact row, and its menu opens on screen', async ({ page }) => {
  await signIn(page);
  await page.goto('/classes');
  // The tab names the semester; the row under it holds its dates, "…" and New class, side by side at every width.
  await expect(page.getByRole('heading', { level: 2, name: 'Current semester' })).toBeAttached();
  const row = page.locator('.semester-row');
  const dates = row.locator('.semester-row-dates');
  const more = row.getByRole('button', { name: 'Current semester options' });
  const add = row.getByRole('link', { name: 'New class' });
  await expect(add).toBeVisible();
  const middle = async (l: typeof row) => { const b = (await l.boundingBox())!; return b.y + b.height / 2; };
  const center = await middle(more);
  expect(Math.abs((await middle(dates)) - center)).toBeLessThan(8);
  expect(Math.abs((await middle(add)) - center)).toBeLessThan(8);
  expect((await row.boundingBox())!.height).toBeLessThanOrEqual(52);
  // Long dates wrap; they never run under the buttons, even on a small phone.
  await page.setViewportSize({ width: 320, height: 700 });
  for (const half of await dates.locator('span').all()) {
    const b = (await half.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual((await more.boundingBox())!.x);
  }
  const addBox = (await add.boundingBox())!;
  expect(addBox.x + addBox.width).toBeLessThanOrEqual(320);
  expect((await row.boundingBox())!.height).toBeLessThanOrEqual(52);
  // New class matches "+ Coursework" on the class page.
  await expect(add).toHaveClass(/\bbtn primary small\b/);

  await more.click();
  const panel = row.locator('.menu-panel');
  await expect(panel.getByRole('button', { name: /Archive semester/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /Add semester/ })).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await panel.getByRole('link', { name: /Edit semester/ }).click();
  await expect(page).toHaveURL(/\/semesters\/a0000000-0000-0000-0000-000000000001$/);
});

test('class form: a failed save of the meeting times saves once on retry, and a moved meeting stays done', async ({ page }) => {
  const NAME = 'ZZZZ 9997 E2E Retry';
  const cleanup = () => service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME);
  await cleanup();
  let failing = 'POST';
  await page.route(/\/rest\/v1\/(class_patterns|occurrence_completions)/, (r) => {
    if (r.request().method() !== failing) return r.fallback();
    failing = '';
    return r.fulfill({ status: 503, json: { message: 'unavailable' } });
  });
  const saved = async () => (await service.from('classes').select('id, class_patterns(start_time)').eq('user_id', DEV_USER_ID).eq('name', NAME)).data!;
  try {
    await signIn(page);
    await page.goto('/classes/new');
    await page.getByLabel('Name', { exact: true }).fill(NAME);
    const meeting = page.getByRole('group', { name: 'Meeting 1' });
    await meeting.getByRole('button', { name: 'Monday' }).click();
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await save.click();
    await expect(page.locator('#class-form-error')).toContainText('Couldn’t save the meeting times');
    await save.click();
    await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
    const rows = await saved();
    expect(rows).toHaveLength(1);
    const [cls] = rows;
    expect(cls.class_patterns).toEqual([{ start_time: '10:00:00' }]);

    const today = todayIn(NY);
    const lastMonday = addDays(today, -((weekdayOf(today) + 6) % 7) - 7);
    await service.from('occurrence_completions').insert({ user_id: DEV_USER_ID, class_id: cls.id, occurrence_date: lastMonday, occurrence_time: '10:00' });
    failing = 'PATCH';
    await page.goto(`/classes/${cls.id}/edit`);
    await meeting.getByLabel('To', { exact: true }).fill('12:30');
    await meeting.getByLabel('From', { exact: true }).fill('11:30');
    await save.click();
    await expect(page.locator('#class-form-error')).toContainText('Couldn’t save the meeting times');
    await save.click();
    await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
    expect((await saved())[0].class_patterns).toEqual([{ start_time: '11:30:00' }]);
    const { data: done } = await service.from('occurrence_completions').select('occurrence_date, occurrence_time').eq('class_id', cls.id);
    expect(done).toEqual([{ occurrence_date: lastMonday, occurrence_time: '11:30:00' }]);
  } finally {
    await cleanup();
  }
});
