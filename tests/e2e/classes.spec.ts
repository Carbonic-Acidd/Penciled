import { expect, test } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { cleanWork, DEV_USER_ID, firstClassId, NY, proofShot, SEMESTER_ID, service, signIn, startClean, WORK } from './helpers';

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

test('classes page: the semester menu is at the right, level with the semester tabs, over one compact row of dates and New class', async ({ page }) => {
  await signIn(page);
  await page.goto('/classes');
  await expect(page.getByRole('heading', { level: 2, name: 'Current semester' })).toBeAttached();
  const row = page.locator('.semester-row');
  const dates = row.locator('.semester-row-dates');
  const bar = page.locator('.classes-bar');
  const more = bar.getByRole('button', { name: 'Current semester options' });
  const add = row.getByRole('link', { name: 'New class' });
  await expect(add).toBeVisible();
  const middle = async (l: typeof row) => { const b = (await l.boundingBox())!; return b.y + b.height / 2; };
  const besideTabs = async () => {
    expect(Math.abs((await middle(more)) - (await middle(bar.getByRole('link', { name: 'Current semester' }))))).toBeLessThan(4);
    const button = (await more.boundingBox())!;
    const edge = (await bar.boundingBox())!;
    const gap = edge.x + edge.width - (button.x + button.width);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(32);
  };
  await besideTabs();
  expect(Math.abs((await middle(dates)) - (await middle(add)))).toBeLessThan(8);
  expect((await row.boundingBox())!.height).toBeLessThanOrEqual(52);
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 700 });
  await besideTabs();
  for (const half of await dates.locator('span').all()) {
    const b = (await half.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual((await add.boundingBox())!.x);
  }
  const addBox = (await add.boundingBox())!;
  expect(addBox.x + addBox.width).toBeLessThanOrEqual(320);
  expect((await row.boundingBox())!.height).toBeLessThanOrEqual(52);
  // New class matches "+ Coursework" on the class page.
  await expect(add).toHaveClass(/\bbtn primary small\b/);

  await more.click();
  const panel = bar.locator('.menu-panel');
  await expect(panel.getByRole('button', { name: /Archive semester/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /Add semester/ })).toBeVisible();
  const panelFits = async () => {
    const box = (await panel.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  };
  await panelFits();
  await page.setViewportSize(size);
  await panelFits();
  await proofShot(page, 'semester-menu');
  await panel.getByRole('link', { name: /Edit semester/ }).click();
  await expect(page).toHaveURL(`/semesters/${SEMESTER_ID}`);
});

test('classes page: too many semester tabs scroll beside the menu, with the selected one in view', async ({ page }) => {
  const NAME = 'E2E long semester';
  const cleanup = () => service.from('semesters').delete().eq('user_id', DEV_USER_ID).like('name', `${NAME}%`);
  await cleanup();
  try {
    await service.from('semesters').insert(Array.from({ length: 9 }, (_, i) => (
      { user_id: DEV_USER_ID, name: `${NAME} ${i + 1}`, start_date: `${2040 + i}-01-10`, end_date: `${2040 + i}-05-10` }
    ))).throwOnError();
    await signIn(page);
    await page.goto('/classes');
    const bar = page.locator('.classes-bar');
    await expect(bar.getByRole('link', { name: `${NAME} 9` })).toBeAttached();
    const edge = (await bar.boundingBox())!;
    const tabs = bar.getByRole('navigation', { name: 'Semesters' });
    const strip = (await tabs.boundingBox())!;
    const more = (await bar.getByRole('button', { name: 'Current semester options' }).boundingBox())!;
    expect(Math.abs(more.y + more.height / 2 - (strip.y + strip.height / 2))).toBeLessThan(4);
    expect(strip.x + strip.width).toBeLessThanOrEqual(more.x);
    expect(await tabs.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
    expect(edge.x + edge.width - (more.x + more.width)).toBeLessThanOrEqual(32);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await proofShot(page, 'many-semesters');
    const last = bar.getByRole('link', { name: `${NAME} 9` });
    await last.click();
    await expect(bar.getByRole('button', { name: `${NAME} 9 options` })).toBeInViewport();
    await page.reload();
    await expect(last).toBeInViewport({ ratio: 0.95 });
    await proofShot(page, 'last-semester');
    await page.setViewportSize({ width: 390, height: 300 });
    await page.evaluate(() => scrollTo(0, 120));
    const { id } = (await service.from('semesters').select('id').eq('user_id', DEV_USER_ID).eq('name', `${NAME} 1`).single().throwOnError()).data!;
    await page.evaluate((url) => (history.pushState(null, '', url), dispatchEvent(new PopStateEvent('popstate'))), `/classes?semester=${id}`);
    await expect(bar.getByRole('button', { name: `${NAME} 1 options` })).toBeAttached();
    expect(await page.evaluate(() => scrollY)).toBe(120);
  } finally {
    await cleanup();
  }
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

test('classes page: tally marks count the weeks of the semester, and only while it runs', async ({ page }) => {
  const today = todayIn(NY);
  const sunday = addDays(today, -weekdayOf(today));
  const term = (name: string, from: number, to: number) => ({ user_id: DEV_USER_ID, name: `E2E ${name}`, start_date: addDays(sunday, from), end_date: addDays(sunday, to) });
  const clean = () => service.from('semesters').delete().eq('user_id', DEV_USER_ID).like('name', 'E2E %');
  await clean();
  const { data } = await service.from('semesters').insert([term('running', -13, 45), term('next', 60, 150), term('past', -200, -100), term('typo', -13, 9000)]).select('id, name').throwOnError();
  const open = (name: string) => page.goto(`/classes?semester=${data!.find((s) => s.name === `E2E ${name}`)!.id}`);
  try {
    await signIn(page);
    await open('running');
    await expect(page.getByText('Week 3 of 9', { exact: true })).toBeVisible();
    const marks = page.locator('.semester-tally path:not(.edge)');
    await expect(marks).toHaveCount(9);
    await expect(page.locator('.semester-tally path.made')).toHaveCount(3);
    await expect(page.locator('.semester-tally path.now')).toHaveCount(1);
    await expect(page.locator('.semester-tally path.edge')).toHaveCount(1);
    const drawing = () => marks.evaluateAll((all) => all.filter((el) => getComputedStyle(el).animationName !== 'none').length);
    expect(await drawing()).toBe(3);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await drawing()).toBe(0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const other of ['next', 'past']) {
      await open(other);
      await expect(page.getByRole('heading', { level: 2, name: `E2E ${other}` })).toBeAttached();
      await expect(page.locator('.semester-tally')).toHaveCount(0);
    }
    await open('typo');
    await expect(page.getByText(/^Week 3 of \d+$/)).toBeVisible();
    await expect(page.locator('.semester-tally path')).toHaveCount(0);
    await page.goto(`/classes?semester=${SEMESTER_ID}`);
    await expect(page.getByText(/^Week \d+ of \d+$/)).toBeVisible();
    await proofShot(page, 'semester-tally');
  } finally {
    await clean();
  }
});
