import { expect, test, type Page } from '@playwright/test';
import { zonedToUtc } from '../../shared/time';
import { makePdf } from '../fixtures/make-pdf';
import { atRest, CS_ID, DEV_USER_ID, item, MATH_ID, phone, proofShot, service, signIn } from './helpers';

const NY = 'America/New_York';
const TITLES = ['E2E Inbox One', 'E2E Inbox Two', 'E2E Inbox Copy'];
const keyOf = (title: string) => `syllabus:${title}`;
const card = (page: Page, title: string) => page.locator('.review-item[data-item-id]', { hasText: title });
const editing = (page: Page) => page.locator('.review-item', { has: page.locator('.review-editor') });
const message = (page: Page) => page.locator('.inbox-message').first();

async function approveAs(page: Page, title: string) {
  await editing(page).getByLabel('Title').fill(title);
  if (phone(page)) await expect(page.locator('.phone-keys')).toBeVisible();
  await atRest(page);
  await editing(page).getByRole('button', { name: 'Approve with changes' }).click();
}

async function clearInbox() {
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID);
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', 'E2E Inbox%');
}
async function openInbox(page: Page, titles: string[], duplicates: string[] = []) {
  await clearInbox();
  const { error } = await service.from('review_items').insert(titles.map((title) => ({
    user_id: DEV_USER_ID, source: 'syllabus', kind: 'coursework_new', class_id: MATH_ID, external_key: keyOf(title), fingerprint: keyOf(title), is_likely_duplicate: duplicates.includes(title),
    payload: { title, kind: 'assignment', class_id: MATH_ID, due_at: zonedToUtc('2035-02-10', '23:59', NY).toISOString() },
  })));
  if (error) throw error;
  await signIn(page);
  await page.goto('/review');
  await expect(page.locator('.review-item')).toHaveCount(titles.length);
}
const statuses = async () => Object.fromEntries((await service.from('review_items').select('external_key, status').eq('user_id', DEV_USER_ID)).data!.map((r) => [r.external_key, r.status]));
const added = async () => (await service.from('coursework').select('title, due_at').eq('user_id', DEV_USER_ID).like('title', 'E2E Inbox%')).data!;

test.afterAll(clearInbox);

test('Inbox editor: a typed date is kept as typed, and a cleared time stops the approval', async ({ page }) => {
  await openInbox(page, [TITLES[0]]);
  await card(page, TITLES[0]).getByRole('button', { name: 'Edit' }).click();
  const [date, time] = [editing(page).getByLabel('Date'), editing(page).getByLabel('Time')];
  await date.focus();
  for (const key of '01092035') await page.keyboard.press(key);
  await expect(date).toHaveValue('2035-01-09');

  await time.fill('');
  await expect(time).toHaveValue('');
  await editing(page).getByRole('button', { name: 'Approve with changes' }).click();
  await expect(message(page)).toContainText('Choose a date and time.');
  await proofShot(page, 'inbox-no-time');
  expect(await added()).toEqual([]);
  await expect(date).toHaveValue('2035-01-09');
  await expect(time).toHaveValue('');

  await time.fill('17:15');
  await editing(page).getByRole('button', { name: 'Approve with changes' }).click();
  await expect(page.locator('.toast')).toContainText('Approved');
  expect((await added()).map((c) => Date.parse(c.due_at))).toEqual([zonedToUtc('2035-01-09', '17:15', NY).getTime()]);
});

test('Inbox editor: leaving with changes asks first, and staying keeps what was typed', async ({ page }) => {
  await openInbox(page, [TITLES[0]]);
  const answers: boolean[] = [];
  let asked = 0;
  page.on('dialog', async (d) => {
    asked++;
    expect(d.message()).toContain('Leave without saving?');
    await (answers.shift() ? d.accept() : d.dismiss());
  });
  const tapTab = async (name: string | RegExp) => {
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.getByRole('navigation', { name: 'Main' }).filter({ visible: true }).getByRole('link', { name }).click();
  };
  const toClasses = () => tapTab('Classes');
  const openEditor = () => card(page, TITLES[0]).getByRole('button', { name: 'Edit' }).click();

  await test.step('an editor opened but not touched never asks', async () => {
    await openEditor();
    await toClasses();
    await expect(page).toHaveURL(/\/classes$/);
    expect(asked).toBe(0);
  });

  await page.goBack();
  await openEditor();
  await editing(page).getByLabel('Type').selectOption('quiz');
  const date = editing(page).getByLabel('Date');
  const asSent = await date.inputValue();

  await test.step('a date changed and put back has nothing to lose', async () => {
    await date.fill('2035-03-01');
    await date.fill(asSent);
    await editing(page).getByLabel('Type').selectOption('assignment');
    await toClasses();
    await expect(page).toHaveURL(/\/classes$/);
    expect(asked).toBe(0);
    await page.goBack();
    await openEditor();
  });

  await date.fill('2035-03-01');
  await tapTab(/^Inbox/);
  expect(asked).toBe(0);
  answers.push(false);
  await toClasses();
  await expect(page).toHaveURL(/\/review$/);
  expect(asked).toBe(1);
  await expect(editing(page).getByLabel('Date')).toHaveValue('2035-03-01');
  await proofShot(page, 'inbox-edit-kept');

  answers.push(true);
  await toClasses();
  await expect(page).toHaveURL(/\/classes$/);
  expect(asked).toBe(2);

  await test.step('approving the changes leaves nothing to ask about', async () => {
    await page.goBack();
    await openEditor();
    await approveAs(page, 'E2E Inbox Renamed');
    await expect(page.locator('.toast')).toContainText('Approved: E2E Inbox Renamed');
    await toClasses();
    await expect(page).toHaveURL(/\/classes$/);
    expect(asked).toBe(2);
  });
});

test('Inbox: leaving asks about a flipped past-due chip, and not once it is flipped back', async ({ page }) => {
  await openInbox(page, [TITLES[0]]);
  await service.from('review_items').update({ payload: { title: TITLES[0], kind: 'assignment', class_id: MATH_ID, due_at: zonedToUtc('2026-01-10', '23:59', NY).toISOString() } }).eq('user_id', DEV_USER_ID).throwOnError();
  await page.reload();
  const chip = card(page, TITLES[0]).getByRole('button', { name: 'Past due' });
  const classes = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true }).getByRole('link', { name: 'Classes' });
  let asked = 0;
  page.on('dialog', async (d) => {
    asked++;
    await d.dismiss();
  });
  await chip.click();
  await classes.click();
  await expect(page).toHaveURL(/\/review$/);
  expect(asked).toBe(1);
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.click();
  await classes.click();
  await expect(page).toHaveURL(/\/classes$/);
  expect(asked).toBe(1);
});

test('Inbox editor: a blank title is asked for in plain words, and the toast names the new one', async ({ page }) => {
  await openInbox(page, [TITLES[0]]);
  await card(page, TITLES[0]).getByRole('button', { name: 'Edit' }).click();
  await approveAs(page, '   ');
  await expect(message(page)).toHaveText('1 failed: Give it a title.');
  await approveAs(page, 'E2E Inbox Renamed');
  await expect(page.locator('.toast')).toContainText('Approved: E2E Inbox Renamed');
});

test('Inbox editor: office hours without a day or a time ask for one in plain words', async ({ page }) => {
  await openInbox(page, []);
  await service.from('review_items').insert({
    user_id: DEV_USER_ID, source: 'syllabus', kind: 'office_hours', class_id: MATH_ID, external_key: keyOf('hours'), fingerprint: keyOf('hours'),
    payload: { weekdays: [2], start_time: '14:00', end_time: '15:00', location: 'Room 12' },
  }).throwOnError();
  await page.reload();
  await page.getByRole('button', { name: 'Edit' }).click();
  const approve = editing(page).getByRole('button', { name: 'Approve with changes' });
  const tuesday = editing(page).getByRole('button', { name: 'Tuesday' });
  await tuesday.click();
  await approve.click();
  await expect(message(page)).toHaveText('1 failed: Pick at least one day.');
  await expect(editing(page).locator('.review-when')).toHaveText('No day yet');
  await proofShot(page, 'inbox-no-day');
  await tuesday.click();
  await editing(page).getByLabel('To').fill('');
  await expect(editing(page).locator('.review-when')).toHaveText('No start or end time yet');
  await approve.click();
  await expect(message(page)).toHaveText('1 failed: Choose a start and end time.');
  await editing(page).getByLabel('To').fill('13:00');
  await approve.click();
  await expect(message(page)).toHaveText('1 failed: The end time has to be after the start time.');
  expect(await statuses()).toEqual({ [keyOf('hours')]: 'pending' });
});

test('class page: a replaced syllabus offers a moved exam as a date change, and approving moves it', async ({ page }) => {
  const NAME = 'ZZZZ 9994 E2E Moved Exam';
  const bucket = service.storage.from('syllabi');
  const cleanup = async () => {
    const { data } = await service.from('classes').select('syllabus_path').eq('user_id', DEV_USER_ID).eq('name', NAME);
    const paths = data!.flatMap((c) => c.syllabus_path ?? []);
    if (paths.length) await bucket.remove(paths);
    await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME);
  };
  await clearInbox();
  await cleanup();
  const { data: sem } = await service.from('semesters').select('id').eq('user_id', DEV_USER_ID).limit(1).single();
  const { data: cls } = await service.from('classes').insert({ user_id: DEV_USER_ID, semester_id: sem!.id, name: NAME, start_date: '2027-01-07', end_date: '2027-04-30' }).select('id').single();
  const exams = async () => (await service.from('coursework').select('due_at').eq('class_id', cls!.id)).data!.map((c) => Date.parse(c.due_at));
  const upload = async (day: string) => {
    await page.goto(`/classes/${cls!.id}`);
    await page.locator('.syllabus-upload input[type=file]').setInputFiles({ name: 'syllabus.pdf', mimeType: 'application/pdf', buffer: Buffer.from(makePdf(['ZZZZ 9994 - Spring 2027', `Midterm 1: ${day} at 6:00pm`])) });
    await expect(page.locator('.syllabus-upload')).toContainText('Found 1 exam');
    await page.goto('/review');
    await expect(page.locator('.review-item')).toHaveCount(1);
  };
  try {
    await signIn(page);
    await upload('February 18');
    await page.locator('.review-item').getByRole('button', { name: 'Approve' }).click();
    await expect.poll(exams).toEqual([zonedToUtc('2027-02-18', '18:00', NY).getTime()]);
    await upload('February 25');
    await expect(card(page, 'Midterm 1')).toContainText('Changed');
    await expect(card(page, 'Midterm 1').locator('s')).toContainText('Feb 18');
    await proofShot(page, 'inbox-moved-exam');
    await page.locator('.review-item').getByRole('button', { name: 'Approve' }).click();
    await expect.poll(exams).toEqual([zonedToUtc('2027-02-25', '18:00', NY).getTime()]);
  } finally {
    await cleanup();
  }
});

test('Inbox: Approve all that fails says so and leaves the likely duplicates waiting', async ({ page }) => {
  await openInbox(page, TITLES, [TITLES[2]]);
  const one = (await service.from('review_items').select('id').eq('user_id', DEV_USER_ID).eq('external_key', keyOf(TITLES[0])).single()).data!.id;
  for (const answer of [{ status: 500, json: { error: 'boom' } }, { json: { approved: 0, rejected: 0, undone: 0, failed: [{ id: one, error: 'boom' }] } }]) {
    await page.route('**/api/review', (r) => (r.request().postDataJSON().action === 'approve' ? r.fulfill(answer) : r.fallback()));
    await page.getByRole('button', { name: /Approve all/ }).click();
    await expect(message(page)).toContainText('boom');
    await expect(card(page, TITLES[0])).toBeVisible();
    await expect(card(page, TITLES[2])).toBeVisible();
    expect(await statuses()).toMatchObject({ [keyOf(TITLES[0])]: 'pending', [keyOf(TITLES[2])]: 'pending' });
    await page.unroute('**/api/review');
    await page.reload();
  }
});

test('Inbox: an item already decided in another tab is reported and stays out of Undo', async ({ page }) => {
  await openInbox(page, TITLES.slice(0, 2));
  await page.route('**/api/review', async (r) => {
    if (r.request().postDataJSON().action === 'approve') await service.from('review_items').update({ status: 'rejected' }).eq('user_id', DEV_USER_ID).eq('external_key', keyOf(TITLES[0]));
    await r.fallback();
  });
  await page.getByRole('button', { name: /Approve all/ }).click();
  await expect(message(page)).toHaveText('1 already handled somewhere else.');
  await expect(page.locator('.toast')).toContainText(TITLES[1]);
  await expect(card(page, TITLES[0])).toHaveCount(0);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(card(page, TITLES[1])).toBeVisible();
  expect(await statuses()).toEqual({ [keyOf(TITLES[0])]: 'rejected', [keyOf(TITLES[1])]: 'pending' });

  await service.from('review_items').update({ status: 'pending' }).eq('user_id', DEV_USER_ID).eq('external_key', keyOf(TITLES[0]));
  await page.evaluate(() => window.dispatchEvent(new Event('penciled:data-changed')));
  await expect(card(page, TITLES[0])).toBeVisible();
});

test('a weekly overnight event marked done shows as done on the day after it starts', async ({ page }) => {
  const TITLE = 'E2E Night Duty';
  const done = page.locator('.hg-block.done, .agenda-item.done');
  const cleanup = () => service.from('events').delete().eq('user_id', DEV_USER_ID).eq('title', TITLE);
  await cleanup();
  const { data: ev } = await service.from('events').insert({
    user_id: DEV_USER_ID, title: TITLE, starts_at: '2027-02-07T03:00:00Z', duration_minutes: 240, repeat: 'weekly', weekdays: [6], repeat_until: '2027-03-31',
  }).select('id').single();
  await service.from('occurrence_completions').insert({ user_id: DEV_USER_ID, event_id: ev!.id, occurrence_date: '2027-02-06' });
  try {
    await signIn(page);
    await page.goto('/?view=day&date=2027-02-07');
    await expect(item(page, TITLE)).toHaveCount(1);
    await expect(item(page, TITLE).and(done)).toHaveCount(1);
    await item(page, TITLE).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark not done' }).click();
    await expect(item(page, TITLE).and(done)).toHaveCount(0);
    await expect.poll(async () => (await service.from('occurrence_completions').select('id').eq('event_id', ev!.id)).data).toEqual([]);
  } finally {
    await cleanup();
  }
});

test('class page: a syllabus that can’t be read leaves the old one in place, even under the same name', async ({ page }) => {
  const NAME = 'ZZZZ 9995 E2E Bad Syllabus';
  const bucket = service.storage.from('syllabi');
  const cleanup = async () => {
    const { data } = await service.from('classes').select('syllabus_path').eq('user_id', DEV_USER_ID).eq('name', NAME);
    const paths = data!.flatMap((c) => c.syllabus_path ?? []);
    if (paths.length) await bucket.remove(paths);
    await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME);
  };
  await cleanup();
  const { data: sem } = await service.from('semesters').select('id, start_date, end_date').eq('user_id', DEV_USER_ID).limit(1).single();
  const { data: cls } = await service.from('classes').insert({ user_id: DEV_USER_ID, semester_id: sem!.id, name: NAME, start_date: sem!.start_date, end_date: sem!.end_date }).select('id').single();
  const folder = `${DEV_USER_ID}/${cls!.id}`;
  const good = Buffer.from(makePdf([NAME]));
  const pathNow = async () => (await service.from('classes').select('syllabus_path').eq('id', cls!.id).single()).data!.syllabus_path as string;
  const contents = async () => Buffer.from(await (await bucket.download(await pathNow())).data!.arrayBuffer()).toString();
  try {
    await bucket.upload(`${folder}/good.pdf`, good, { contentType: 'application/pdf' });
    await service.from('classes').update({ syllabus_path: `${folder}/good.pdf` }).eq('id', cls!.id);
    await signIn(page);
    await page.goto(`/classes/${cls!.id}`);
    if (phone(page)) await page.getByRole('button', { name: /Details/ }).click();
    const upload = page.locator('.syllabus-upload input[type=file]');
    const status = page.locator('.syllabus-upload [role=status]');
    for (const name of ['good.pdf', 'broken.pdf']) {
      await upload.setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
      await expect(status).toHaveText('Could not read that PDF');
      expect(await pathNow()).toBe(`${folder}/good.pdf`);
      expect(await contents()).toBe(good.toString());
      expect((await bucket.list(folder)).data!.map((f) => f.name)).toEqual(['good.pdf']);
      await page.reload();
      if (phone(page)) await page.getByRole('button', { name: /Details/ }).click();
    }

    const next = Buffer.from(makePdf([NAME, 'Second edition']));
    await upload.setInputFiles({ name: 'good.pdf', mimeType: 'application/pdf', buffer: next });
    await expect(status).toContainText('Found');
    await expect(page.getByRole('link', { name: 'good.pdf' })).toBeVisible();
    expect(await contents()).toBe(next.toString());
    expect((await bucket.list(folder)).data!.map((f) => f.name)).not.toContain('good.pdf');
  } finally {
    await cleanup();
  }
});

test('Canvas settings: a course set to Don’t import stays that way after the next sync', async ({ page }) => {
  await clearInbox();
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).not('canvas_assignment_id', 'is', null);
  await service.from('canvas_courses').delete().eq('user_id', DEV_USER_ID);
  await service.from('canvas_courses').insert({ user_id: DEV_USER_ID, canvas_course_id: 990102, name: 'ENGW1111FirstYearWriting' });
  try {
    await signIn(page);
    await page.goto('/settings');
    const canvas = page.locator('#canvas');
    await canvas.getByRole('button', { name: 'Sync now' }).click();
    await expect(canvas.locator('.sync-note')).toContainText('Synced');
    await canvas.locator('.course-matches summary').click();
    const course = canvas.getByLabel(/^Class for CS ?3500/);
    await expect(course).toHaveValue(CS_ID);
    await course.selectOption('Don’t import');
    await expect(canvas.locator('.sync-note')).toContainText('won’t be imported');

    const undecided = canvas.getByLabel('Class for ENGW1111FirstYearWriting');
    await expect(undecided.locator('option:checked')).toHaveText('Not matched yet');
    await proofShot(page, 'canvas-course-choice');
    await undecided.selectOption('Don’t import');
    await expect(undecided.locator('option:checked')).toHaveText('Don’t import');

    await canvas.getByRole('button', { name: 'Sync now' }).click();
    await expect(canvas.locator('.sync-note')).toContainText('Synced');
    await expect(canvas.locator('.sync-note')).toContainText('1 course needs a class');
    await expect(course.locator('option:checked')).toHaveText('Don’t import');
    const { data } = await service.from('canvas_courses').select('canvas_course_id, class_id').eq('user_id', DEV_USER_ID).in('canvas_course_id', [9101, 990102]).order('canvas_course_id');
    expect(data).toEqual([{ canvas_course_id: 9101, class_id: null }, { canvas_course_id: 990102, class_id: null }]);

    await course.selectOption({ value: CS_ID });
    await expect(canvas.locator('.sync-note')).toContainText('Synced');
    await expect(course).toHaveValue(CS_ID);
  } finally {
    await service.from('canvas_courses').delete().eq('user_id', DEV_USER_ID);
  }
});

const FEED = 'https://school.instructure.com/feeds/calendars/user_E2eSecret123.ics';
const BAD_FEED = 'https://school.instructure.com/courses/123456789';
const BAD_FEED_ERROR = 'That doesn’t look like a Canvas Calendar Feed link.';

type FakeCanvas = { connected?: boolean; statusFails?: boolean; saving?: Promise<void> };

async function fakeCanvas(page: Page, fake: FakeCanvas = {}) {
  let connected = !!fake.connected;
  await page.route('**/api/canvas-feed', async (route) => {
    if (route.request().method() === 'GET') {
      if (fake.statusFails) return route.fulfill({ status: 500, json: { error: 'Something went wrong.' } });
      return route.fulfill({ json: { connected, hint: connected ? 'school.instructure.com/feeds/calendars/…t123.ics' : null, usingFixtures: false } });
    }
    if (route.request().postDataJSON().url !== FEED) return route.fulfill({ status: 400, json: { error: BAD_FEED_ERROR } });
    await fake.saving;
    connected = true;
    return route.fulfill({ json: { connected } });
  });
  await page.route('**/api/canvas-sync', async (route) => {
    if (route.request().postDataJSON().ifStale) return route.fulfill({ json: { skipped: true } });
    return route.fulfill({ json: connected ? { connected, newItems: 0, changedItems: 0, unmatchedCourses: 0 } : { connected } });
  });
}

const connectCanvas = (page: Page) => page.getByRole('link', { name: 'Connect Canvas' });
const checkCanvas = (page: Page) => page.getByRole('button', { name: 'Check Canvas now' });
const openTab = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).first().click();
const emptyTitle = (page: Page) => page.locator('.inbox-empty strong');

test('Inbox: Connect Canvas opens the steps in Settings, and once connected the Inbox stops asking', async ({ page }) => {
  await clearInbox();
  await fakeCanvas(page);
  await signIn(page);
  await page.goto('/review');
  await expect(emptyTitle(page)).toHaveText('Nothing to review');
  await expect(checkCanvas(page)).toHaveCount(0);
  await proofShot(page, 'inbox-connect-canvas');

  await connectCanvas(page).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.locator('.canvas-steps > li')).toHaveCount(3);
  const field = page.getByLabel('Calendar Feed link', { exact: true });
  await expect(page.locator('.canvas-steps')).toBeInViewport({ ratio: 1 });
  await expect(field).toBeInViewport({ ratio: 1 });
  await proofShot(page, 'settings-canvas-steps');

  const connect = page.getByRole('button', { name: 'Connect', exact: true });
  await field.fill(BAD_FEED);
  await connect.click();
  await expect(page.getByText(BAD_FEED_ERROR)).toBeVisible();
  await expect(field).toHaveValue(BAD_FEED);

  await field.fill(FEED);
  await connect.click();
  await expect(page.locator('#canvas .status-pill')).toHaveText('Connected');
  await expect(page.locator('.sync-note')).toHaveText('Canvas connected. Synced: 0 new, 0 changed.');
  await proofShot(page, 'settings-canvas-connected');
  await openTab(page, 'Inbox');
  await expect(emptyTitle(page)).toHaveText('All caught up');
  await expect(checkCanvas(page)).toBeVisible();
  await expect(connectCanvas(page)).toHaveCount(0);
  await proofShot(page, 'inbox-canvas-connected');
});

test('Inbox: a connected student is not asked to connect Canvas', async ({ page }) => {
  await clearInbox();
  await fakeCanvas(page, { connected: true });
  await signIn(page);
  await page.goto('/settings');
  await expect(page.locator('#canvas .status-pill')).toHaveText('Connected');
  await openTab(page, 'Inbox');
  await expect(checkCanvas(page)).toBeVisible();
  await expect(emptyTitle(page)).toHaveText('All caught up');
  await expect(connectCanvas(page)).toHaveCount(0);
});

test('Inbox: when Canvas status is unknown, checking finds it is off and offers Connect Canvas', async ({ page }) => {
  await clearInbox();
  await fakeCanvas(page, { statusFails: true });
  await signIn(page);
  await page.goto('/review');
  await expect(connectCanvas(page)).toHaveCount(0);
  await checkCanvas(page).click();
  await expect(connectCanvas(page)).toBeVisible();
  await expect(page.getByText('Add your Calendar Feed link in Settings.')).toHaveCount(0);
});

test('Inbox: Connect Canvas goes away when a link still saving in Settings connects', async ({ page }) => {
  await clearInbox();
  let finishSaving = () => {};
  await fakeCanvas(page, { saving: new Promise((done) => (finishSaving = done)) });
  await signIn(page);
  await page.goto('/settings');
  await page.getByLabel('Calendar Feed link', { exact: true }).fill(FEED);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await openTab(page, 'Inbox');
  await expect(connectCanvas(page)).toBeVisible();
  finishSaving();
  await expect(checkCanvas(page)).toBeVisible();
  await expect(connectCanvas(page)).toHaveCount(0);
});
