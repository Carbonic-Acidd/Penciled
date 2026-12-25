import { expect, test, type Dialog, type Page } from '@playwright/test';
import { addDays, todayIn } from '../../shared/time';
import { CS_ID, DEV_USER_ID, openAddSheet, proofShot, service, signIn } from './helpers';

// Login and the coursework form, at phone and laptop widths. Cleans up after itself.
const WORK = 'E2E form item';
const TAG = 'E2E form bug';
const NAMED = { events: 'title', coursework: 'title', classes: 'name', semesters: 'name', saved_colors: 'name' } as const;

const cleanWork = () => service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', `${WORK}%`);

const cleanTagged = async () => {
  for (const [table, column] of Object.entries(NAMED)) await service.from(table).delete().eq('user_id', DEV_USER_ID).like(column, `${TAG}%`);
};
const tagged = async (table: keyof typeof NAMED, name: string) => (await service.from(table).select('id').eq('user_id', DEV_USER_ID).like(NAMED[table], `${TAG} ${name}%`)).data!.length;

async function hold(page: Page, table: string, method: string) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**/rest/v1/${table}*`, async (r) => {
    if (r.request().method() === method) await held;
    await r.fallback();
  });
  return release;
}

async function loseFirstAnswer(page: Page, table: string) {
  let lost = false;
  await page.route(`**/rest/v1/${table}*`, async (r) => {
    if (r.request().method() !== 'POST' || lost) return r.fallback();
    lost = true;
    await r.fetch();
    await r.abort('failed');
  });
}

async function openSemesterForm(page: Page) {
  await page.goto('/classes');
  await page.getByRole('button', { name: /options$/ }).click();
  await page.getByRole('button', { name: /Add semester/ }).click();
}

test.beforeEach(async () => {
  // No auto Canvas sync on open.
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
});

test('login: a wrong password is refused, a new account signs up, sign out returns to login', async ({ page }, info) => {
  const email = `e2e-${info.project.name}-${Date.now()}@penciled.local`;
  try {
    await page.goto('/');
    await page.getByLabel('Email').fill('dev@penciled.local');
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('.month')).toHaveCount(0);

    await page.getByRole('button', { name: 'Create an account' }).click();
    // The words roll in instead of snapping (the old copy is aria-hidden, so the name is only the new words), and the
    // old copy is gone once the roll lands. Only the end state is checked: the roll itself is shorter than a slow CI frame.
    await expect(page.getByRole('button', { name: 'Create account', exact: true })).toBeVisible();
    await expect(page.locator('.login-sheet .btn .roll-in')).toHaveText('Create account');
    await expect(page.locator('.roll-out')).toHaveCount(0);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.locator('.month')).toBeVisible();

    await page.getByRole('link', { name: 'Settings' }).first().click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  } finally {
    const { data } = await service.auth.admin.listUsers({ perPage: 1000 });
    const user = data?.users.find((u) => u.email === email);
    if (user) await service.auth.admin.deleteUser(user.id);
  }
});

test('coursework form: create, edit and delete an assignment', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await cleanWork();
  const { data: cls } = await service.from('classes').select('id').eq('user_id', DEV_USER_ID).order('name').limit(1).single();
  const due = addDays(todayIn('America/New_York'), 1);
  try {
    await signIn(page);

    await test.step('create', async () => {
      await page.goto(`/coursework/new?class=${cls!.id}`);
      await expect(page.getByRole('heading', { level: 1, name: 'New coursework' })).toBeVisible();
      await page.getByLabel('Title').fill(WORK);
      await page.getByLabel('Due date').fill(due);
      await page.getByLabel('Due time').fill('17:00');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`date=${due}`));
      await expect(page.getByRole('button', { name: new RegExp(WORK) }).first()).toBeVisible();
      const { data } = await service.from('coursework').select('kind, source').eq('user_id', DEV_USER_ID).eq('title', WORK).single();
      expect(data).toEqual({ kind: 'assignment', source: 'manual' });
    });

    await test.step('edit', async () => {
      await page.getByRole('button', { name: new RegExp(WORK) }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Edit coursework' })).toBeVisible();
      await page.getByLabel('Title').fill(`${WORK} edited`);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('button', { name: new RegExp(`${WORK} edited`) }).first()).toBeVisible();
    });

    await test.step('delete', async () => {
      await page.getByRole('button', { name: new RegExp(`${WORK} edited`) }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
      await page.getByRole('button', { name: 'Delete assignment' }).click();
      await expect(page).not.toHaveURL(/\/coursework\//);
      await expect(page.getByRole('button', { name: new RegExp(WORK) })).toHaveCount(0);
      const { count } = await service.from('coursework').select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID).like('title', `${WORK}%`);
      expect(count).toBe(0);
    });
  } finally {
    await cleanWork();
  }
});

test('event form: Back asks before dropping typed changes, and Cancel in a fresh tab goes to the calendar', async ({ page }) => {
  await signIn(page);
  await openAddSheet(page);
  await page.getByRole('link', { name: 'Event', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'New event' })).toBeVisible();
  const title = page.getByLabel('Title', { exact: true });
  await title.fill('E2E unsaved event');
  const asked: string[] = [];
  page.once('dialog', (d) => (asked.push(d.message()), void d.dismiss()));
  await page.goBack();
  await expect(page).toHaveURL(/\/events\/new/);
  expect(asked).toEqual(['Leave without saving? Your changes will be lost.']);
  await expect(title).toHaveValue('E2E unsaved event');
  page.once('dialog', (d) => void d.accept());
  await page.goBack();
  await expect(page.locator('.month')).toBeVisible();

  const fresh = await page.context().newPage();
  await fresh.goto('/events/new');
  await fresh.getByRole('button', { name: 'Cancel' }).click();
  await expect(fresh.locator('.month')).toBeVisible();
  await expect(fresh).toHaveURL(/\/$/);
});

test('forms: a load that finishes late never wipes what was typed', async ({ page }) => {
  const TITLE = 'E2E late load';
  const cleanup = () => service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  await cleanup();
  const { data: ev } = await service.from('events').insert({ user_id: DEV_USER_ID, title: TITLE, starts_at: new Date().toISOString(), duration_minutes: 60 }).select('id').single();
  const lateSecond = async (match: (url: string) => boolean) => {
    let seen = 0;
    let done!: () => void;
    const late = new Promise<void>((resolve) => (done = resolve));
    await page.route(
      (url) => match(url.href),
      async (route) => {
        if (route.request().method() !== 'GET' || ++seen !== 2) return route.fallback();
        const response = await route.fetch();
        await new Promise((r) => setTimeout(r, 1500));
        await route.fulfill({ response });
        done();
      },
    );
    return { late, seen: () => seen };
  };
  try {
    await signIn(page);
    const forms: [string, (url: string) => boolean, string][] = [
      ['/classes/new', (u) => u.includes('/rest/v1/semesters'), 'Name'],
      ['/coursework/new', (u) => u.includes('/rest/v1/classes') && u.includes('end_date=gte'), 'Title'],
      [`/events/${ev!.id}`, (u) => u.includes('/rest/v1/events') && u.includes(`id=eq.${ev!.id}`), 'Title'],
    ];
    for (const [path, match, label] of forms) await test.step(path, async () => {
      const { late, seen } = await lateSecond(match);
      await page.goto(path);
      const field = page.getByLabel(label, { exact: true });
      await field.fill(`${TITLE} typed`);
      await expect.poll(seen, { message: 'the form loads twice under StrictMode' }).toBeGreaterThanOrEqual(2);
      await late;
      await page.waitForLoadState('networkidle');
      await expect(field).toHaveValue(`${TITLE} typed`);
      await page.unrouteAll();
    });
  } finally {
    await cleanup();
  }
});

test('class form: Cancel in a fresh tab goes to the calendar', async ({ page }) => {
  await signIn(page);
  const fresh = await page.context().newPage();
  await fresh.goto('/classes/new');
  await fresh.getByRole('button', { name: 'Cancel' }).click();
  await expect(fresh.locator('.month')).toBeVisible();
  await expect(fresh).toHaveURL(/\/$/);
});

test('color wheel: a double tap on "Save and use" saves the color once', async ({ page }) => {
  const NAME = 'E2E Double Tap';
  const clean = () => service.from('saved_colors').delete().eq('user_id', DEV_USER_ID).ilike('name', NAME);
  await clean();
  try {
    await signIn(page);
    await page.goto('/events/new');
    await page.getByRole('button', { name: 'Choose a color' }).click();
    await page.getByLabel('Name to save this color as').fill(NAME);
    await page.getByRole('button', { name: 'Save and use' }).dblclick();
    const swatch = page.getByRole('group', { name: 'Color' }).getByRole('button', { name: NAME });
    await expect(swatch).toHaveAttribute('aria-pressed', 'true');
    await expect(swatch).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveCount(0);
    const { data } = await service.from('saved_colors').select('id').eq('user_id', DEV_USER_ID).ilike('name', NAME);
    expect(data).toHaveLength(1);
  } finally {
    await clean();
  }
});

test('event form: a cleared or half-typed date or time never blanks the app', async ({ page }) => {
  const TITLE = `${TAG} half typed`;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await cleanTagged();
  try {
    await signIn(page);
    await page.goto('/events/new?date=garbage');
    const heading = page.getByRole('heading', { level: 1, name: 'New event' });
    const start = page.getByLabel('Start', { exact: true });
    const end = page.getByLabel('End', { exact: true });
    await expect(page.getByLabel('Date', { exact: true })).toHaveValue(todayIn('America/New_York'));
    await page.getByLabel('Title', { exact: true }).fill(TITLE);
    await page.getByRole('button', { name: 'Weekly', exact: true }).click();
    for (const [field, value] of [[page.getByLabel('Starts', { exact: true }), '2027-02-01'], [start, '14:00'], [end, '15:30']] as const) {
      await field.fill('');
      await expect(heading).toBeVisible();
      if (field === start) await proofShot(page, 'event-time-cleared');
      await field.fill(value);
      await expect(heading).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(/date=2027-02-01/);
    const { data } = await service.from('events').select('starts_at, duration_minutes, weekdays').eq('user_id', DEV_USER_ID).eq('title', TITLE).single();
    expect(data).toEqual({ starts_at: '2027-02-01T19:00:00+00:00', duration_minutes: 90, weekdays: [1] });
    expect(errors).toEqual([]);
  } finally {
    await cleanTagged();
  }
});

test('forms: a save or delete that lands after you left never touches the next form', async ({ page }) => {
  const NEXT = `${TAG} next form`;
  await cleanTagged();
  const { data: old } = await service.from('events').insert({ user_id: DEV_USER_ID, title: `${TAG} old`, starts_at: new Date().toISOString(), duration_minutes: 60 }).select('id').single();
  const toEventForm = (query: string) => page.evaluate((to) => {
    history.pushState({ fromApp: true }, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, `/events/new${query}`);
  const save = () => page.getByRole('button', { name: 'Save', exact: true }).click();
  const cases: [name: string, path: string, table: string, method: string, send: () => Promise<void>, stored: () => Promise<number>][] = [
    ['event', '/events/new', 'events', 'POST', async () => {
      await page.getByLabel('Title', { exact: true }).fill(`${TAG} late event`);
      await save();
    }, () => tagged('events', 'late event')],
    ['coursework', `/coursework/new?class=${CS_ID}`, 'coursework', 'POST', async () => {
      await page.getByLabel('Title', { exact: true }).fill(`${TAG} late work`);
      await save();
    }, () => tagged('coursework', 'late work')],
    ['class', '/classes/new', 'classes', 'POST', async () => {
      await page.getByLabel('Name', { exact: true }).fill(`${TAG} late class`);
      await page.getByRole('button', { name: 'Monday' }).click();
      await save();
    }, async () => (await service.from('class_patterns').select('id, classes!inner(name)').eq('classes.name', `${TAG} late class`)).data!.length],
    ['event delete', `/events/${old!.id}`, 'events', 'DELETE', () => page.getByRole('button', { name: 'Delete event' }).click(), async () => 1 - (await tagged('events', 'old'))],
  ];
  try {
    await signIn(page);
    for (const [name, path, table, method, send, stored] of cases) await test.step(name, async () => {
      const accept = (d: Dialog) => void d.accept();
      page.on('dialog', accept);
      const release = await hold(page, table, method);
      await page.goto(path);
      await send();
      await toEventForm('?date=2027-02-02');
      const title = page.getByLabel('Title', { exact: true });
      await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2027-02-02');
      await expect(title).toHaveValue('');
      await title.fill(NEXT);
      page.off('dialog', accept);
      const asked: string[] = [];
      page.once('dialog', (d) => (asked.push(d.message()), void d.dismiss()));
      release();
      await expect.poll(stored).toBe(1);
      await page.waitForTimeout(500);
      await expect(page).toHaveURL(/\/events\/new\?date=2027-02-02/);
      await expect(title).toHaveValue(NEXT);
      expect(asked).toEqual([]);
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect.poll(() => asked).toEqual(['Leave without saving? Your changes will be lost.']);
      await expect(title).toHaveValue(NEXT);
      await page.unrouteAll();
      if (name !== 'event') return;
      await save();
      await expect.poll(() => tagged('events', 'next form')).toBe(1);
      expect(await tagged('events', 'late event')).toBe(1);
    });
  } finally {
    await cleanTagged();
  }
});

test('forms: Save again after a lost answer keeps one item', async ({ page }) => {
  await cleanTagged();
  const forms: [path: string, table: 'events' | 'coursework' | 'classes', label: string][] = [
    ['/events/new', 'events', 'Title'],
    [`/coursework/new?class=${CS_ID}`, 'coursework', 'Title'],
    ['/classes/new', 'classes', 'Name'],
  ];
  try {
    await signIn(page);
    for (const [path, table, label] of forms) await test.step(table, async () => {
      await loseFirstAnswer(page, table);
      await page.goto(path);
      await page.getByLabel(label, { exact: true }).fill(`${TAG} lost`);
      if (table === 'classes') await page.getByRole('button', { name: 'Monday' }).click();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('Check your connection and try again');
      expect(await tagged(table, 'lost')).toBe(1);
      await page.getByLabel(label, { exact: true }).fill(`${TAG} lost, saved again`);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page).not.toHaveURL(/\/new/);
      expect(await tagged(table, 'lost')).toBe(1);
      expect(await tagged(table, 'lost, saved again')).toBe(1);
    });
  } finally {
    await cleanTagged();
  }
});

test('forms: saving an item that was deleted elsewhere says so and keeps the form', async ({ page }) => {
  await cleanTagged();
  const { data: event } = await service.from('events').insert({ user_id: DEV_USER_ID, title: `${TAG} gone`, starts_at: new Date().toISOString(), duration_minutes: 60 }).select('id').single();
  const { data: work } = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'assignment', title: `${TAG} gone`, due_at: new Date().toISOString() }).select('id').single();
  try {
    await signIn(page);
    for (const [table, id] of [['events', event!.id], ['coursework', work!.id]]) await test.step(table, async () => {
      await page.goto(`/${table}/${id}`);
      const title = page.getByLabel('Title', { exact: true });
      await expect(title).toHaveValue(`${TAG} gone`);
      await service.from(table).delete().eq('id', id);
      await title.fill(`${TAG} gone, edited`);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('has been deleted');
      if (table === 'events') await proofShot(page, 'event-deleted-elsewhere');
      await expect(page).toHaveURL(new RegExp(id));
      await expect(title).toHaveValue(`${TAG} gone, edited`);
    });
  } finally {
    await cleanTagged();
  }
});

test('class form: two tabs saving one class keep its meetings once, and newly approved office hours stay', async ({ page }) => {
  await cleanTagged();
  const { data: sem } = await service.from('semesters').select('id, start_date, end_date').eq('user_id', DEV_USER_ID).order('start_date', { ascending: false }).limit(1).single();
  const { data: cls } = await service.from('classes').insert({ user_id: DEV_USER_ID, semester_id: sem!.id, name: `${TAG} tabs`, start_date: sem!.start_date, end_date: sem!.end_date }).select('id').single();
  const pattern = (kind: string, day: number) => ({ user_id: DEV_USER_ID, class_id: cls!.id, kind, weekdays: [day], start_time: '09:00', end_time: '10:00' });
  await service.from('class_patterns').insert([pattern('meeting', 1), pattern('office_hours', 2), pattern('office_hours', 3)]);
  const stored = async () => (await service.from('class_patterns').select('kind, weekdays, start_time').eq('class_id', cls!.id)).data!.map((p) => `${p.kind} ${p.weekdays} ${p.start_time.slice(0, 5)}`).sort();
  try {
    await signIn(page);
    const other = await page.context().newPage();
    for (const tab of [page, other]) {
      await tab.goto(`/classes/${cls!.id}/edit`);
      await expect(tab.getByRole('group', { name: 'Office hours 2' })).toBeVisible();
    }
    await service.from('class_patterns').insert(pattern('office_hours', 4));

    await page.getByRole('button', { name: 'Add meeting time' }).click();
    await page.getByRole('group', { name: 'Meeting 2' }).getByRole('button', { name: 'Friday' }).click();
    await loseFirstAnswer(page, 'class_patterns');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Couldn’t save the meeting times');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: `${TAG} tabs` })).toBeVisible();
    expect(await stored()).toEqual(['meeting 1 09:00', 'meeting 5 10:00', 'office_hours 2 09:00', 'office_hours 3 09:00', 'office_hours 4 09:00']);

    await other.getByRole('group', { name: 'Meeting 1' }).getByLabel('From', { exact: true }).fill('08:30');
    await other.getByRole('group', { name: 'Office hours 1' }).getByRole('button', { name: 'Remove these hours' }).click();
    const [left] = await other.getByRole('group', { name: 'Office hours 1' }).locator('[aria-pressed=true]').evaluateAll((days) => days.map((d) => d.getAttribute('aria-label')));
    await other.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(other.getByRole('heading', { level: 1, name: `${TAG} tabs` })).toBeVisible();
    expect(await stored()).toEqual(['meeting 1 08:30', `office_hours ${left === 'Tuesday' ? 2 : 3} 09:00`, 'office_hours 4 09:00']);
  } finally {
    await cleanTagged();
  }
});

test('classes: a double click on "Add semester" adds one', async ({ page }) => {
  await cleanTagged();
  try {
    await signIn(page);
    const release = await hold(page, 'semesters', 'POST');
    await openSemesterForm(page);
    await page.getByRole('textbox', { name: 'Name' }).fill(`${TAG} twice`);
    await page.getByLabel('Starts').fill('2028-01-03');
    await page.getByLabel('Ends').fill('2028-04-28');
    await page.getByRole('button', { name: 'Add semester', exact: true }).dblclick();
    release();
    await expect(page.getByRole('link', { name: `${TAG} twice` }).first()).toBeVisible();
    await page.waitForTimeout(500);
    expect(await tagged('semesters', 'twice')).toBe(1);
  } finally {
    await cleanTagged();
  }
});

test('forms: a title or name of only spaces is refused', async ({ page }) => {
  await cleanTagged();
  const { data: sem } = await service.from('semesters').insert({ user_id: DEV_USER_ID, name: `${TAG} spaces`, start_date: '2028-01-03', end_date: '2028-04-28' }).select('id').single();
  const forms: [path: string, label: string, button: string][] = [
    ['/events/new', 'Title', 'Save'],
    [`/coursework/new?class=${CS_ID}`, 'Title', 'Save'],
    ['/classes/new', 'Name', 'Save'],
    [`/semesters/${sem!.id}`, 'Name', 'Save'],
    ['/classes', 'Name', 'Add semester'],
  ];
  const writes: string[] = [];
  await page.route('**/rest/v1/**', (r) => {
    if (!['POST', 'PATCH'].includes(r.request().method())) return r.fallback();
    writes.push(r.request().url());
    return r.abort();
  });
  try {
    await signIn(page);
    for (const [path, label, button] of forms) await test.step(path, async () => {
      if (path === '/classes') {
        await openSemesterForm(page);
        await page.getByLabel('Starts').fill('2028-01-03');
        await page.getByLabel('Ends').fill('2028-04-28');
      } else await page.goto(path);
      const field = page.getByRole('textbox', { name: label, exact: true });
      await field.fill('   ');
      if (path === '/classes/new') await page.getByRole('button', { name: 'Monday' }).click();
      writes.length = 0;
      await page.getByRole('button', { name: button, exact: true }).click();
      await expect(page.getByRole('alert')).toContainText(/^Give /);
      expect(writes).toEqual([]);
    });
  } finally {
    await cleanTagged();
  }
});

test('color wheel: Enter in its fields uses the color and stays on the form', async ({ page }) => {
  await cleanTagged();
  try {
    await signIn(page);
    await page.goto('/events/new');
    await page.getByLabel('Title', { exact: true }).fill(`${TAG} color`);
    const picker = page.getByRole('group', { name: 'Color' });
    const hex = page.getByLabel('Hex');
    await picker.getByRole('button', { name: 'Choose a color' }).click();
    await hex.fill('#22aa');
    await hex.press('Enter');
    await expect(hex).toBeVisible();
    await hex.fill('#22aa55');
    await hex.press('Enter');
    await expect(hex).toHaveCount(0);
    await expect(picker.getByRole('button', { name: 'Custom' })).toHaveAttribute('aria-pressed', 'true');

    await picker.getByRole('button', { name: 'Custom' }).click();
    await page.getByLabel('Brightness').press('Enter');
    await expect(hex).toHaveCount(0);

    await picker.getByRole('button', { name: 'Custom' }).click();
    await page.getByLabel('Name to save this color as').fill(`${TAG} green`);
    await page.getByLabel('Name to save this color as').press('Enter');
    await expect(picker.getByRole('button', { name: `${TAG} green` })).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/\/events\/new$/);
    expect(await tagged('events', 'color')).toBe(0);
    expect(await tagged('saved_colors', 'green')).toBe(1);
  } finally {
    await cleanTagged();
  }
});

test('forms: focus stays in place when the pressed button disappears', async ({ page }) => {
  await cleanTagged();
  try {
    await signIn(page);
    await page.goto('/classes/new');
    await page.getByRole('button', { name: 'Add Office hours' }).press('Enter');
    await expect(page.getByRole('group', { name: 'Office hours 1' }).getByRole('button', { name: 'Sunday' })).toBeFocused();

    await page.goto('/events/new');
    const toggle = page.getByRole('group', { name: 'Color' }).getByRole('button', { expanded: false });
    for (const name of ['Cancel', 'Use this color']) {
      await toggle.press('Enter');
      await page.locator('.color-wheel-panel').getByRole('button', { name, exact: true }).press('Enter');
      await expect(toggle).toBeFocused();
    }
    await toggle.press('Enter');
    await page.getByLabel('Name to save this color as').fill(`${TAG} blue`);
    await page.getByRole('button', { name: 'Save and use' }).press('Enter');
    await expect(toggle).toBeFocused();
  } finally {
    await cleanTagged();
  }
});
