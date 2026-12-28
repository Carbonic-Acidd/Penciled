import { expect, test } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { cleanWork, DEV_USER_ID, firstClassId, keepSignedIn, NY, phone, proofShot, SEMESTER_ID, service, signIn, startClean, WORK } from './helpers';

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

test('class page: the card shows the professor and room in full, and Details opens everything else', async ({ page }) => {
  const NAME = 'ZZZZ 9995 E2E Card';
  const TEACHER = 'Prof. Bartholomew Featherstonehaugh-Lerner';
  const ROOM = 'Behrakis Health Sciences Center 320, lower lecture hall';
  const cleanup = () => service.from('classes').delete().eq('user_id', DEV_USER_ID).like('name', `${NAME}%`);
  await cleanup();
  const base = { user_id: DEV_USER_ID, semester_id: SEMESTER_ID, start_date: '2026-09-09', end_date: '2026-12-18', color: '#2563eb' };
  const add = async (cls: { name: string; teacher?: string; teacher_email?: string; teacher_phone?: string; location?: string }) =>
    (await service.from('classes').insert({ ...base, ...cls }).select('id').single().throwOnError()).data!.id;
  try {
    const full = await add({ name: NAME, teacher: TEACHER, teacher_email: 'b.lerner@example.edu', teacher_phone: '617-555-0123', location: ROOM });
    const empty = await add({ name: `${NAME} empty` });
    await service.from('class_patterns').insert([
      { user_id: DEV_USER_ID, class_id: full, kind: 'meeting', weekdays: [1, 4], start_time: '11:45', end_time: '13:25', location: null },
      { user_id: DEV_USER_ID, class_id: full, kind: 'meeting', weekdays: [3], start_time: '14:50', end_time: '16:30', location: 'Snell Library 033' },
      { user_id: DEV_USER_ID, class_id: full, kind: 'office_hours', weekdays: [2], start_time: '14:00', end_time: '15:00', location: 'WVH 308' },
    ]).throwOnError();
    await signIn(page);
    await page.goto(`/classes/${full}`);
    const about = page.getByRole('complementary', { name: 'About this class' });
    const toggle = about.getByRole('button', { name: 'Details' });
    const rest = ['Mon, Thu 11:45am – 1:25pm', 'Wed 2:50pm – 4:30pm', 'Snell Library 033', 'Tue 2pm – 3pm', 'WVH 308', 'b.lerner@example.edu', '617-555-0123', 'Sep 9 – Dec 18, 2026', 'Upload syllabus'];
    const shown = async (visible: boolean) => {
      for (const text of rest) await expect(about.getByText(text)).toBeVisible({ visible });
    };
    for (const icon of ['Professor', 'Location']) await expect(about.getByRole('img', { name: icon })).toBeVisible();
    for (const text of [TEACHER, ROOM]) {
      const line = about.getByText(text);
      await expect(line).toBeVisible();
      expect(await line.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    }
    if (phone(page)) {
      await shown(false);
      await expect(page.getByRole('region', { name: 'Coursework' }).getByRole('button', { name: /^To do/ })).toBeInViewport();
      await proofShot(page, 'class-card-folded');
      const room = (await about.getByText(ROOM).boundingBox())!;
      await page.mouse.click(room.x + room.width / 2, room.y + room.height / 2);
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    } else {
      await expect(toggle).toBeHidden();
    }
    await shown(true);
    await about.getByText('Upload syllabus').scrollIntoViewIfNeeded();
    await expect(about.getByText('Upload syllabus')).toBeInViewport();
    await page.evaluate(() => scrollTo(0, 0));
    await expect(about.getByRole('link', { name: 'b.lerner@example.edu' })).toHaveAttribute('href', 'mailto:b.lerner@example.edu');
    await expect(about.getByRole('link', { name: '617-555-0123' })).toHaveAttribute('href', 'tel:6175550123');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await proofShot(page, 'class-card-open');
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
    await proofShot(page, 'class-card-open-dark');
    if (phone(page)) {
      await toggle.press('Enter');
      await shown(false);
      await proofShot(page, 'class-card-folded-dark');
    }

    await page.goto(`/classes/${empty}`);
    if (phone(page)) await toggle.click();
    await expect(about.getByText('Upload syllabus')).toBeVisible();
    await expect(about.getByRole('img')).toHaveCount(0);
    for (const label of ['Meets', 'Contact', 'Office hours']) await expect(about.getByText(label, { exact: true })).toHaveCount(0);
    await proofShot(page, 'class-card-empty');
  } finally {
    await cleanup();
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

test('opened again two days later, class pages count from now, not from the day they were saved', async ({ page }) => {
  await cleanWork();
  const classId = await firstClassId();
  const today = todayIn(NY);
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: classId, kind: 'assignment', title: WORK, due_at: zonedToUtc(addDays(today, 1), '12:00', NY).toISOString() }).throwOnError();
  try {
    await signIn(page);
    await keepSignedIn(page);
    await page.clock.setFixedTime(zonedToUtc(today, '09:00', NY));
    const row = page.locator(`a.notebook[href="/classes/${classId}"] .notebook-due-row`, { hasText: WORK });
    await page.goto('/classes');
    await expect(row).toContainText('Tomorrow');
    await page.goto(`/classes/${classId}`);
    await expect(page.locator('.work-row', { hasText: WORK })).not.toContainText('Overdue');

    await page.clock.setFixedTime(zonedToUtc(addDays(today, 2), '09:00', NY));
    await page.goto('/classes');
    await expect(row).toContainText('Overdue');
    await proofShot(page, 'classes-two-days-later');
    await page.goto(`/classes/${classId}`);
    await expect(page.locator('.work-row', { hasText: WORK })).toContainText('Overdue');
    await proofShot(page, 'class-two-days-later');
  } finally {
    await cleanWork();
  }
});
