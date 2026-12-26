import { expect, test, type Page } from '@playwright/test';
import { zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, NY, phone, proofShot, service, signIn, startClean } from './helpers';

const TERM = 'E2E Share Term';
const NAME = 'ZZZZ 4100 Sharing Studio';
const PASSWORD = 'password123';

test.beforeEach(startClean);

const cleanDev = async () => {
  await service.from('semesters').delete().eq('user_id', DEV_USER_ID).eq('name', TERM).throwOnError();
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID).throwOnError();
};

async function seedClass() {
  await cleanDev();
  const user_id = DEV_USER_ID;
  const semester = (await service.from('semesters').insert({ user_id, name: TERM, start_date: '2041-01-07', end_date: '2041-04-26' }).select('id').single().throwOnError()).data!;
  const cls = (await service.from('classes').insert({
    user_id, semester_id: semester.id, name: NAME, teacher: 'Dr. Ada Rivera', teacher_email: 'rivera@example.edu', location: 'Snell 108',
    color: '#db2777', start_date: '2041-01-07', end_date: '2041-04-26',
  }).select('id').single().throwOnError()).data!;
  await service.from('class_patterns').insert([
    { user_id, class_id: cls.id, kind: 'meeting', weekdays: [1, 3], start_time: '14:00', end_time: '15:15', location: null },
    { user_id, class_id: cls.id, kind: 'office_hours', weekdays: [5], start_time: '10:00', end_time: '11:30', location: 'WVH 210' },
  ]).throwOnError();
  const work = (title: string, kind: string, date: string, duration_minutes: number | null) =>
    ({ user_id, class_id: cls.id, kind, title, due_at: zonedToUtc(date, '23:59', NY).toISOString(), duration_minutes, details: 'my private notes', progress: 40, is_completed: false, source: 'manual' });
  await service.from('coursework').insert([
    { ...work('Reading response from long ago', 'assignment', '2020-02-03', null), is_completed: true },
    work('Homework 1: design recipes', 'assignment', '2041-01-18', null),
    work('Midterm', 'exam', '2041-03-10', 90),
  ]).throwOnError();
  return cls.id;
}

async function shareLink(page: Page, classId: string): Promise<string> {
  const native = phone(page);
  await page.addInitScript((useSheet) => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: useSheet ? async (data: ShareData) => void sessionStorage.setItem('shared', data.url ?? '') : undefined,
    });
  }, native);
  if (!native) await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`/classes/${classId}`);
  await page.getByRole('button', { name: 'Share class' }).click();
  const sheet = page.getByRole('dialog', { name: 'Share class' });
  await expect(sheet).toContainText('Your classmate gets the meeting times, room, professor, office hours and 3 due dates. Not your notes, progress or what’s done.');
  const send = sheet.getByRole('button', { name: native ? 'Share link' : 'Copy link' });
  await expect(send).toBeEnabled();
  await proofShot(page, 'share-sheet');
  await service.from('profiles').update({ theme: 'dark' }).eq('user_id', DEV_USER_ID).throwOnError();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Share class' }).click();
  await expect(send).toBeEnabled();
  await proofShot(page, 'share-sheet-dark');
  await send.click();
  await expect(sheet).toHaveCount(0);
  if (!native) await expect(page.locator('.toast', { hasText: 'Link copied' })).toBeVisible();
  const url = await page.evaluate((useSheet) => (useSheet ? sessionStorage.getItem('shared')! : navigator.clipboard.readText()), native);
  expect(url).toMatch(/\/classes\/add#[\w-]+$/);
  return url;
}

const classesOf = async (userId: string) => (await service.from('classes')
  .select('id, name, color, teacher, teacher_email, location, start_date, end_date, syllabus_path, semester_id, class_patterns(kind, weekdays, start_time, end_time, location), coursework(title, kind, due_at, duration_minutes, details, progress, is_completed, source)')
  .eq('user_id', userId).eq('name', NAME).order('created_at').throwOnError()).data!;
const semestersOf = async (userId: string) => (await service.from('semesters').select('id, name, start_date, end_date').eq('user_id', userId).throwOnError()).data!;

test('a shared class takes a new account from the link to its own copy, once', async ({ page, browser }, info) => {
  const email = `share-${info.project.name}-${info.parallelIndex}-${Date.now()}@penciled.local`;
  const classId = await seedClass();
  const context = await browser.newContext();
  const friend = await context.newPage();
  let friendId = '';
  try {
    await signIn(page);
    const url = await shareLink(page, classId);

    await friend.goto(url);
    await friend.getByRole('button', { name: 'Create an account' }).click();
    await friend.getByLabel('Email').fill(email);
    await friend.getByLabel('Password').fill(PASSWORD);
    await friend.getByRole('button', { name: 'Create account' }).click();
    await expect(friend.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
    friendId = (await service.auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === email)!.id;
    await expect(friend.getByRole('heading', { level: 2, name: '3 due dates' })).toBeVisible();
    await expect(friend.getByRole('checkbox', { name: /long ago/ })).not.toBeChecked();
    await expect(friend.getByRole('checkbox', { name: /Homework 1/ })).toBeChecked();
    await expect(friend.getByRole('checkbox', { name: /Midterm/ })).toBeChecked();
    await expect(friend.getByText('Assignment, Mon, Feb 3, 2020, 11:59pm')).toBeVisible();
    await friend.getByRole('checkbox', { name: /long ago/ }).check();
    await friend.getByRole('link', { name: 'Skip to content' }).press('Enter');
    await expect(friend.locator('#main')).toBeFocused();
    await expect(friend.getByRole('checkbox', { name: /long ago/ })).toBeChecked();
    await friend.getByRole('checkbox', { name: /long ago/ }).uncheck();
    await expect(friend.locator('.shared-fields')).toContainText(`${TERM}, Jan 7 – Apr 26, 2041`);
    expect(await friend.getByText('my private notes').count()).toBe(0);
    await proofShot(friend, 'preview-new-account');

    let failing = true;
    await friend.route('**/rest/v1/class_patterns*', (route) => (failing && route.request().method() === 'POST'
      ? route.fulfill({ status: 503, json: { message: 'unavailable' } })
      : route.fallback()));
    const add = friend.getByRole('button', { name: 'Add class' });
    await add.click();
    await expect(friend.getByRole('alert')).toContainText('Couldn’t add the class');
    expect(await classesOf(friendId)).toEqual([]);
    expect(await semestersOf(friendId)).toEqual([]);
    failing = false;

    await add.dblclick();
    await expect(friend).toHaveURL(/\/classes\/[0-9a-f-]{36}$/);
    await expect(friend.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
    await expect(friend.getByText('Midterm')).toBeVisible();
    await proofShot(friend, 'added-class');
    const [semester, ...otherSemesters] = await semestersOf(friendId);
    expect(otherSemesters).toEqual([]);
    expect(semester).toMatchObject({ name: TERM, start_date: '2041-01-07', end_date: '2041-04-26' });
    const [cls, ...others] = await classesOf(friendId);
    expect(others).toEqual([]);
    expect(cls).toMatchObject({
      teacher: 'Dr. Ada Rivera', teacher_email: 'rivera@example.edu', location: 'Snell 108', start_date: '2041-01-07', end_date: '2041-04-26',
      syllabus_path: null, semester_id: semester.id, color: '#2563eb',
    });
    expect(cls.class_patterns.sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
      { kind: 'meeting', weekdays: [1, 3], start_time: '14:00:00', end_time: '15:15:00', location: null },
      { kind: 'office_hours', weekdays: [5], start_time: '10:00:00', end_time: '11:30:00', location: 'WVH 210' },
    ]);
    const clean = { details: null, progress: null, is_completed: false, source: 'manual' };
    expect(cls.coursework.sort((a, b) => a.due_at.localeCompare(b.due_at))).toEqual([
      { ...clean, title: 'Homework 1: design recipes', kind: 'assignment', due_at: '2041-01-19T04:59:00+00:00', duration_minutes: null },
      { ...clean, title: 'Midterm', kind: 'exam', due_at: '2041-03-11T03:59:00+00:00', duration_minutes: 90 },
    ]);

    await friend.goto(url);
    await expect(friend.getByText('You already have this class.')).toBeVisible();
    await expect(friend.getByRole('link', { name: 'Open it' })).toHaveAttribute('href', `/classes/${cls.id}`);
    await expect(friend.getByRole('combobox', { name: 'Semester' })).toHaveValue(semester.id);
    await service.from('profiles').update({ theme: 'dark' }).eq('user_id', friendId).throwOnError();
    await friend.reload();
    await expect(friend.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(friend.getByText('You already have this class.')).toBeVisible();
    await proofShot(friend, 'already-have-dark');
    const size = friend.viewportSize()!;
    await friend.setViewportSize({ width: 320, height: 700 });
    expect(await friend.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await friend.setViewportSize(size);
    failing = true;
    await friend.getByRole('button', { name: 'Add a second one' }).click();
    await expect(friend.getByRole('alert')).toContainText('Couldn’t add the class');
    expect((await classesOf(friendId)).map((c) => c.id)).toEqual([cls.id]);
    expect((await semestersOf(friendId)).map((s) => s.id)).toEqual([semester.id]);
    failing = false;
    await friend.getByRole('button', { name: 'Add a second one' }).click();
    await expect(friend).toHaveURL(/\/classes\/[0-9a-f-]{36}$/);
    const both = await classesOf(friendId);
    expect(both).toHaveLength(2);
    expect(both[1].color).not.toBe(both[0].color);
    expect(await semestersOf(friendId)).toHaveLength(1);
    expect(await classesOf(DEV_USER_ID)).toHaveLength(1);
  } finally {
    await context.close();
    if (friendId) await service.auth.admin.deleteUser(friendId);
    await cleanDev();
  }
});

test('a shared class link survives sign-in, and a damaged one only shows an error', async ({ page }) => {
  const classId = await seedClass();
  try {
    await signIn(page);
    const url = await shareLink(page, classId);
    const hash = new URL(url).hash;
    await page.evaluate(() => localStorage.clear());
    await page.goto(url);
    await page.getByLabel('Email').fill((await service.auth.admin.getUserById(DEV_USER_ID)).data.user!.email!);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('You already have this class.')).toBeVisible();

    await page.evaluate(() => (location.hash = 'not-a-class'));
    await expect(page.getByText('This class link doesn’t work. Ask for a new one.')).toBeVisible();
    await proofShot(page, 'broken-link');
    await page.evaluate((next) => (location.hash = next), hash);
    await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
    await page.goto(`/classes/add#${'A'.repeat(120_000)}`);
    await expect(page.getByText('This class link doesn’t work. Ask for a new one.')).toBeVisible();
    expect(await classesOf(DEV_USER_ID)).toHaveLength(1);
  } finally {
    await cleanDev();
  }
});
