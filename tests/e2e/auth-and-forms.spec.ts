import { expect, test, type Dialog, type Page, type Request } from '@playwright/test';
import { PRESETS } from '../../shared/colors';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { CS_ID, DEV_EMAIL, DEV_SERVER, DEV_USER_ID, openAddSheet, openColorWheel, proofShot, service, signIn } from './helpers';
import { nextTerm } from '../../src/features/classes/next-term';
import { controlTime, followRequests, letTimePass, requestsHandled } from './quiet';

// Login and the coursework form, at phone and laptop widths. Cleans up after itself.
const WORK = 'E2E form item';
const TAG = 'E2E form bug';
const NAMED = { events: 'title', coursework: 'title', classes: 'name', semesters: 'name', saved_colors: 'name' } as const;

const cleanWork = () => service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', `${WORK}%`);

const cleanTagged = async () => {
  for (const [table, column] of Object.entries(NAMED)) await service.from(table).delete().eq('user_id', DEV_USER_ID).like(column, `${TAG}%`);
};
const sameTime = (a: string, b: Date) => expect(new Date(a).toISOString()).toBe(b.toISOString());
const NY = 'America/New_York';
async function addClass(name: string, from: string, to: string, meetings: [weekdays: number[], start: string, end: string][]) {
  const { data: sem } = await service.from('semesters').select('id').eq('user_id', DEV_USER_ID).limit(1).single();
  const { data: cls, error } = await service.from('classes').insert({ user_id: DEV_USER_ID, semester_id: sem!.id, name: `${TAG} ${name}`, start_date: from, end_date: to }).select('id').single();
  if (error) throw error;
  await service.from('class_patterns').insert(meetings.map(([weekdays, start_time, end_time]) => ({ user_id: DEV_USER_ID, class_id: cls.id, weekdays, start_time, end_time })));
  return cls.id as string;
}
const meetingsOf = async (classId: string) => (await service.from('class_patterns').select('weekdays, start_time, end_time').eq('class_id', classId)).data!.map((p) => `${p.weekdays} ${p.start_time.slice(0, 5)}-${p.end_time.slice(0, 5)}`).sort();
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();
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

async function fakeSemesters(page: Page, rows: object[] = []) {
  await page.route('**/rest/v1/semesters*', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: rows }) : r.fallback()));
}

const newSemester = (page: Page) => ({
  name: page.getByRole('textbox', { name: 'Name' }),
  starts: page.getByLabel('Starts'),
  ends: page.getByLabel('Ends'),
  add: page.getByRole('button', { name: 'Add semester', exact: true }),
  guess: page.getByText('These dates are a guess.'),
});

test.beforeEach(async () => {
  // No auto Canvas sync on open.
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
});

for (const theme of ['light', 'dark'] as const)
  test(`login fetches only the ${theme} logo, and the other one when the theme changes`, async ({ page }) => {
    const other = theme === 'light' ? 'dark' : 'light';
    const file = { light: /\/logo(?!-dark)[^/]*\.webp/, dark: /\/logo-dark[^/]*\.webp/ };
    const fetched: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'image' && /\/logo[^/]*$/.test(r.url())) fetched.push(file.dark.test(r.url()) ? 'dark' : 'light');
    });
    await page.addInitScript((t) => localStorage.setItem('penciled-theme', t), theme);
    await page.goto('/');
    await expect(page.locator('.login .logo-mark')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(fetched).toEqual([theme]);
    await expect(page.locator('.login .logo-mark')).toHaveCSS('background-image', file[theme]);

    await page.evaluate((t) => (document.documentElement.dataset.theme = t), other);
    await expect(page.locator('.login .logo-mark')).toHaveCSS('background-image', file[other]);
    await expect.poll(() => fetched).toEqual([theme, other]);
  });

for (const theme of ['light', 'dark'])
  test(`login: the ${theme} squiggle is drawn from under a paper-colored cover, which then goes away`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('penciled-theme', t), theme);
    await page.addInitScript(() => document.addEventListener('animationstart', (e) => {
      if (e.animationName !== 'logo-cover') return;
      const cover = (e.target as Element).querySelector('rect')!;
      const { fill, visibility } = getComputedStyle(cover);
      document.documentElement.dataset.cover = `${visibility} ${fill === getComputedStyle(document.body).backgroundColor ? 'paper' : fill}`;
    }));
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-cover', 'visible paper');
    await expect(page.locator('.login .logo-mark svg')).toBeHidden();
  });

for (const media of [{ reducedMotion: 'reduce' }, { forcedColors: 'active' }, { media: 'print' }] as const)
  test(`login: the squiggle has no cover with ${Object.values(media)[0]} ${Object.keys(media)[0]}`, async ({ page }) => {
    await page.emulateMedia(media);
    await page.goto('/');
    await expect(page.locator('.login .logo-mark svg')).toHaveCSS('display', 'none');
  });

test('the logo prints', async ({ page }) => {
  const images = async () => (await page.pdf()).toString('latin1').split('/Subtype /Image').length - 1;
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const withLogo = await images();
  await page.addStyleTag({ content: '.logo-mark { background: none !important; }' });
  expect(withLogo).toBeGreaterThan(await images());
});

test('login: a wrong password is refused, a new account signs up, sign out returns to login', async ({ page }, info) => {
  const email = `e2e-${info.project.name}-${Date.now()}@penciled.local`;
  try {
    await page.goto('/');
    await page.getByLabel('Email').fill(DEV_EMAIL);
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
      await page.getByLabel('Due time').fill('11:00');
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
  followRequests(page);
  const { data: ev } = await service.from('events').insert({ user_id: DEV_USER_ID, title: TITLE, starts_at: new Date().toISOString(), duration_minutes: 60 }).select('id').single();
  const lateSecond = async (match: (url: string) => boolean) => {
    let seen = 0;
    let done!: () => void;
    const late = new Promise<void>((resolve) => (done = resolve));
    let release!: () => void;
    let held: Request | undefined;
    const typed = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      (url) => match(url.href),
      async (route) => {
        if (route.request().method() !== 'GET' || ++seen !== 2) return route.fallback();
        held = route.request();
        const response = await route.fetch();
        await typed;
        await route.fulfill({ response });
        done();
      },
    );
    return { late, release, held: () => held, seen: () => seen };
  };
  try {
    await signIn(page);
    const forms: [string, (url: string) => boolean, string][] = [
      ['/classes/new', (u) => u.includes('/rest/v1/semesters'), 'Name'],
      ['/coursework/new', (u) => u.includes('/rest/v1/classes') && u.includes('end_date=gte'), 'Title'],
      [`/events/${ev!.id}`, (u) => u.includes('/rest/v1/events') && u.includes(`id=eq.${ev!.id}`), 'Title'],
    ];
    for (const [path, match, label] of forms) await test.step(path, async () => {
      const { late, release, held, seen } = await lateSecond(match);
      await page.goto(`${DEV_SERVER}${path}`);
      const field = page.getByLabel(label, { exact: true });
      await expect.poll(seen, { message: 'the form loads twice under StrictMode' }).toBeGreaterThanOrEqual(2);
      await requestsHandled(page, held());
      const opensBeforeTheLateLoad = await field.isVisible();
      if (!opensBeforeTheLateLoad) release();
      await field.fill(`${TITLE} typed`);
      release();
      await late;
      await requestsHandled(page);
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

for (const [form, label] of [['event', 'Choose a color'], ['class', 'Automatic']]) {
  test(`${form} form: the "${label}" color button stays still while the saved colors load`, async ({ page }) => {
    await signIn(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/rest/v1/saved_colors*', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(form === 'event' ? '/events/new' : '/classes/new');
    if (form === 'event') await page.getByRole('button', { name: 'Add Color' }).click();
    const picker = page.getByRole('group', { name: 'Color' });
    const wheelButton = picker.getByRole('button', { name: label });
    const saved = picker.getByRole('button', { name: 'Parties' });
    const place = () => wheelButton.evaluate((el) => {
      const [button, group] = [el, el.parentElement!].map((e) => e.getBoundingClientRect());
      return { x: button.x - group.x, y: button.y - group.y };
    });
    await expect(wheelButton).toBeVisible();
    await expect(saved).toHaveCount(0);
    const before = await place();
    await wheelButton.scrollIntoViewIfNeeded();
    await proofShot(page, `${form}-colors-loading`);
    release();
    await expect(saved).toBeVisible();
    expect(await place()).toEqual(before);
    await proofShot(page, `${form}-colors-loaded`);
  });
}

test('color wheel: a double tap on "Save and use" saves the color once', async ({ page }) => {
  const NAME = 'E2E Double Tap';
  const clean = () => service.from('saved_colors').delete().eq('user_id', DEV_USER_ID).ilike('name', NAME);
  await clean();
  try {
    await signIn(page);
    await page.goto('/events/new');
    await openColorWheel(page);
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
  await controlTime(page);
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
    }, async () => (await service.from('class_patterns').select('id, classes!inner(name)').eq('user_id', DEV_USER_ID).eq('classes.name', `${TAG} late class`)).data!.length],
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
      await letTimePass(page, 500);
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

for (const { form, path, field, table } of [
  { form: 'event', path: '/events/new', field: 'Title', table: 'events' },
  { form: 'coursework', path: `/coursework/new?class=${CS_ID}`, field: 'Title', table: 'coursework' },
  { form: 'class', path: '/classes/new', field: 'Name', table: 'classes' },
] as const) {
  test(`${form} form: what you type while it saves is kept, and saved with a second Save`, async ({ page }) => {
    await cleanTagged();
    try {
      await signIn(page);
      await page.goto(path);
      const text = page.getByLabel(field, { exact: true });
      await text.fill(`${TAG} slow`);
      if (form === 'class') await page.getByRole('button', { name: 'Monday' }).click();
      const release = await hold(page, table, 'POST');
      await save(page);
      await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
      await text.focus();
      await text.pressSequentially(' and more');
      release();
      await expect(page.getByRole('alert')).toContainText('Saved, except what you changed since.');
      await expect(text).toHaveValue(`${TAG} slow and more`);
      await expect(text).toBeFocused();
      expect(await tagged(table, 'slow and more')).toBe(0);
      await proofShot(page, `typed-while-saving-${form}`);

      await save(page);
      await expect(page).not.toHaveURL(/\/new/);
      expect(await tagged(table, 'slow')).toBe(1);
      expect(await tagged(table, 'slow and more')).toBe(1);
      if (form === 'class') expect((await service.from('class_patterns').select('id, classes!inner(name)').eq('user_id', DEV_USER_ID).eq('classes.name', `${TAG} slow and more`)).data).toHaveLength(1);
    } finally {
      await cleanTagged();
    }
  });
}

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
    expect(await stored()).toEqual(['meeting 1 08:30', 'meeting 5 10:00', `office_hours ${left === 'Tuesday' ? 2 : 3} 09:00`, 'office_hours 4 09:00']);
  } finally {
    await cleanTagged();
  }
});

test('classes: the new semester comes filled in, and one tap adds it', async ({ page }) => {
  let id = '';
  try {
    await fakeSemesters(page);
    await signIn(page);
    await page.goto('/classes');
    await page.getByRole('button', { name: 'Add semester' }).click();
    const form = newSemester(page);
    const offered = nextTerm(todayIn(NY), []);
    await expect(form.add).toBeFocused();
    await expect(form.name).toHaveValue(offered.name);
    await expect(form.starts).toHaveAccessibleDescription(/These dates are a guess/);
    await proofShot(page, 'new-semester-filled');

    const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/rest/v1/semesters'));
    await form.add.click();
    id = (await sent).postDataJSON().id;
    await expect(form.name).toHaveCount(0);
    const { data } = await service.from('semesters').select('name, start_date, end_date').eq('id', id).single();
    expect(data).toEqual({ name: offered.name, start_date: offered.start, end_date: offered.end });
  } finally {
    if (id) await service.from('semesters').delete().eq('id', id);
  }
});

test('classes: another term’s name refits the new semester’s dates, and a date changed by hand stays', async ({ page }) => {
  await fakeSemesters(page);
  await signIn(page);
  await page.goto('/classes');
  await page.getByRole('button', { name: 'Add semester' }).click();
  const form = newSemester(page);

  await form.name.fill("Fall '27");
  await expect(form.starts).toHaveValue('2027-09-08');
  await expect(form.ends).toHaveValue('2027-12-17');
  await form.name.fill('Fall 2027');
  await proofShot(page, 'new-semester-renamed');

  await form.ends.fill('2027-12-10');
  await expect(form.guess).toBeVisible();
  await form.name.fill('Spring 2028');
  await expect(form.starts).toHaveValue('2028-01-10');
  await expect(form.ends).toHaveValue('2027-12-10');
  await form.starts.fill('2027-09-01');
  await expect(form.guess).toHaveCount(0);
});

test('classes: what was typed in the linked semester form survives a reload and a failed save', async ({ page }) => {
  const rows: object[] = [];
  await fakeSemesters(page, rows);
  await signIn(page);
  await page.route('**/rest/v1/semesters*', (r) => (r.request().method() === 'POST' ? r.abort('failed') : r.fallback()));
  await page.goto('/classes?add=semester');
  const form = newSemester(page);
  await form.name.fill('My own term');
  await form.starts.fill('2027-09-01');
  await form.ends.fill('2027-12-10');
  const kept = async () => {
    await expect(form.name).toHaveValue('My own term');
    await expect(form.starts).toHaveValue('2027-09-01');
    await expect(form.ends).toHaveValue('2027-12-10');
  };

  rows.push({ id: crypto.randomUUID(), name: `${TAG} arrived`, start_date: '2020-01-01', end_date: '2020-05-01', is_archived: false, classes: [] });
  await page.evaluate(() => window.dispatchEvent(new Event('penciled:data-changed')));
  await expect(page.getByRole('link', { name: `${TAG} arrived` })).toBeVisible();
  await kept();

  await form.add.click();
  await expect(page.getByRole('alert')).toContainText('Check your connection and try again');
  await kept();
});

test('classes: New class with no semester links to the open semester form', async ({ page }) => {
  await fakeSemesters(page);
  await signIn(page);
  await page.goto('/classes/new');
  await page.locator('.empty').getByRole('link', { name: 'Classes' }).click();
  await expect(newSemester(page).add).toBeFocused();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/classes$/);
  await expect(newSemester(page).name).toHaveCount(0);
});

test('classes: a slow save from the linked semester form leaves you on the page you moved to', async ({ page }) => {
  await fakeSemesters(page);
  await signIn(page);
  await page.goto('/classes?add=semester');
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/rest/v1/semesters*', async (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    await held;
    await r.fulfill({ status: 201 });
  });
  await newSemester(page).add.click();
  await page.getByRole('link', { name: 'Settings' }).filter({ visible: true }).click();
  await expect(page).toHaveURL('/settings');
  const saved = page.waitForResponse((r) => r.url().includes('/rest/v1/semesters') && r.request().method() === 'POST');
  release();
  await saved;
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL('/settings');
});

test('classes: a semester added from the menu gets its tab', async ({ page }) => {
  await cleanTagged();
  try {
    await signIn(page);
    await openSemesterForm(page);
    const form = newSemester(page);
    await expect(form.add).toBeFocused();
    await form.name.fill(`${TAG} added`);
    await form.add.click();
    await expect(page.getByRole('link', { name: `${TAG} added` })).toBeVisible();
    await proofShot(page, 'new-semester-added');
  } finally {
    await cleanTagged();
  }
});

test('classes: a double click on "Add semester" adds one', async ({ page }) => {
  await cleanTagged();
  await controlTime(page);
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
    await letTimePass(page, 500);
    expect(await tagged('semesters', 'twice')).toBe(1);
  } finally {
    await cleanTagged();
  }
});

test('class form: a class that moves takes its quizzes, exams and done marks along', async ({ page }) => {
  await cleanTagged();
  const today = todayIn(NY);
  const monday = addDays(today, 7 - weekdayOf(today) + 1);
  const wednesday = addDays(monday, 2);
  const id = await addClass('moves', addDays(monday, -28), addDays(monday, 28), [[[1, 3], '10:00', '11:05']]);
  const work = (kind: string, title: string, date: string, time: string, duration_minutes: number | null = null) =>
    ({ user_id: DEV_USER_ID, class_id: id, kind, title: `${TAG} ${title}`, due_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes });
  await service.from('coursework').insert([
    work('quiz', 'quiz', monday, '10:00'),
    work('exam', 'midterm', wednesday, '10:00', 65),
    work('exam', 'evening exam', wednesday, '19:00', 120),
    work('assignment', 'essay', monday, '10:00'),
  ]);
  const doneDays = [addDays(monday, -7), addDays(wednesday, -7)];
  await service.from('occurrence_completions').insert(doneDays.map((occurrence_date) => ({ user_id: DEV_USER_ID, class_id: id, occurrence_date, occurrence_time: '10:00' })));
  const due = async (title: string) => (await service.from('coursework').select('due_at, duration_minutes').eq('user_id', DEV_USER_ID).eq('title', `${TAG} ${title}`).single()).data!;
  const marks = async () => (await service.from('occurrence_completions').select('occurrence_date, occurrence_time').eq('class_id', id).order('occurrence_date')).data!.map((r) => `${r.occurrence_date} ${r.occurrence_time.slice(0, 5)}`);
  try {
    await signIn(page);
    await page.goto(`/classes/${id}/edit`);
    const first = page.getByRole('group', { name: 'Meeting 1' });
    await first.getByLabel('From', { exact: true }).fill('11:30');
    await first.getByLabel('To', { exact: true }).fill('12:20');
    await first.getByRole('button', { name: 'Monday' }).click();
    await page.getByRole('button', { name: 'Add meeting time' }).click();
    const second = page.getByRole('group', { name: 'Meeting 2' });
    await second.getByRole('button', { name: 'Monday' }).click();
    await second.getByLabel('From', { exact: true }).fill('14:00');
    await second.getByLabel('To', { exact: true }).fill('15:00');
    await save(page);
    await expect(page.getByRole('heading', { level: 1, name: `${TAG} moves` })).toBeVisible();

    expect(await marks()).toEqual([`${doneDays[0]} 14:00`, `${doneDays[1]} 11:30`]);
    sameTime((await due('quiz')).due_at, zonedToUtc(monday, '14:00', NY));
    sameTime((await due('midterm')).due_at, zonedToUtc(wednesday, '11:30', NY));
    expect((await due('midterm')).duration_minutes).toBe(50);
    sameTime((await due('evening exam')).due_at, zonedToUtc(wednesday, '19:00', NY));
    sameTime((await due('essay')).due_at, zonedToUtc(monday, '10:00', NY));

    await page.goto(`/?view=day&date=${monday}`);
    await expect(page.getByRole('button', { name: new RegExp(`${TAG} quiz.* 3pm$`) })).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`(?<!due, )${TAG} moves`) })).toHaveCount(0);
    await proofShot(page, 'quiz-moved-with-class');
  } finally {
    await cleanTagged();
  }
});

test('class form: Save again after exams failed to move finishes the move once', async ({ page }) => {
  await cleanTagged();
  const today = todayIn(NY);
  const id = await addClass('retry', addDays(today, -7), addDays(today, 14), [[[0, 1, 2, 3, 4, 5, 6], '09:00', '10:00'], [[0, 1, 2, 3, 4, 5, 6], '10:00', '11:00']]);
  const day = addDays(today, 1);
  const quiz = (title: string, time: string) => ({ user_id: DEV_USER_ID, class_id: id, kind: 'quiz', title: `${TAG} ${title}`, due_at: zonedToUtc(day, time, NY).toISOString() });
  await service.from('coursework').insert([quiz('nine', '09:00'), quiz('ten', '10:00')]);
  const due = async (title: string) => (await service.from('coursework').select('due_at').eq('user_id', DEV_USER_ID).eq('title', `${TAG} ${title}`).single()).data!.due_at;
  try {
    await signIn(page);
    await page.goto(`/classes/${id}/edit`);
    const at = async (i: number) => page.getByRole('group', { name: `Meeting ${i}` }).getByLabel('From', { exact: true });
    const nineFirst = (await (await at(1)).inputValue()) === '09:00';
    const [nine, ten] = nineFirst ? [1, 2] : [2, 1];
    const move = async (i: number, from: string, to: string) => {
      const row = page.getByRole('group', { name: `Meeting ${i}` });
      await row.getByLabel('From', { exact: true }).fill(from);
      await row.getByLabel('To', { exact: true }).fill(to);
    };
    await move(nine, '10:00', '11:00');
    await move(ten, '11:00', '12:00');
    let patches = 0;
    await page.route('**/rest/v1/coursework*', async (r) => {
      if (r.request().method() !== 'PATCH' || ++patches !== 1) return r.fallback();
      await r.fetch();
      await r.abort('failed');
    });
    await save(page);
    await expect(page.getByRole('alert')).toContainText('Check your connection and try again');
    await move(ten, '11:30', '12:30');
    await save(page);
    await expect(page.getByRole('heading', { level: 1, name: `${TAG} retry` })).toBeVisible();
    sameTime(await due('nine'), zonedToUtc(day, '10:00', NY));
    sameTime(await due('ten'), zonedToUtc(day, '11:30', NY));
  } finally {
    await cleanTagged();
  }
});

test('class form: Save again after a lost answer goes by the class as it was before the first try', async ({ page }) => {
  await cleanTagged();
  const today = todayIn(NY);
  const monday = addDays(today, 7 - weekdayOf(today) + 1);
  const last = addDays(monday, 28);
  const id = await addClass('first try', addDays(monday, -7), last, [[[1], '10:00', '11:00']]);
  await service.from('class_patterns').insert({ user_id: DEV_USER_ID, class_id: id, kind: 'office_hours', weekdays: [2], start_time: '10:00', end_time: '11:00' });
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: id, kind: 'quiz', title: `${TAG} late quiz`, due_at: zonedToUtc(last, '10:00', NY).toISOString() });
  const lose = async (table: string, method: string) => {
    let lost = false;
    await page.route(`**/rest/v1/${table}*`, async (r) => {
      if (r.request().method() !== method || lost) return r.fallback();
      lost = true;
      await r.fetch();
      await r.abort('failed');
    });
  };
  try {
    await signIn(page);
    await page.goto(`/classes/${id}/edit`);
    const meeting = page.getByRole('group', { name: 'Meeting 1' });
    const tuesday = page.getByRole('group', { name: 'Office hours 1' }).getByRole('button', { name: 'Tuesday' });
    await page.getByLabel('Last meeting').fill(addDays(monday, 7));
    await meeting.getByLabel('From', { exact: true }).fill('13:00');
    await meeting.getByLabel('To', { exact: true }).fill('14:00');
    await tuesday.click();
    await lose('classes', 'PATCH');
    await save(page);
    await expect(page.getByRole('alert')).toContainText('Couldn’t save the class');
    await lose('class_patterns', 'DELETE');
    await save(page);
    await expect(page.getByRole('alert')).toContainText('Couldn’t save the meeting times');
    expect(await meetingsOf(id)).toEqual(['1 13:00-14:00']);
    await page.getByLabel('Last meeting').fill(last);
    await tuesday.click();
    await save(page);
    await expect(page.getByRole('heading', { level: 1, name: `${TAG} first try` })).toBeVisible();
    expect(await meetingsOf(id)).toEqual(['1 13:00-14:00', '2 10:00-11:00']);
    sameTime((await service.from('coursework').select('due_at').eq('user_id', DEV_USER_ID).eq('title', `${TAG} late quiz`).single()).data!.due_at, zonedToUtc(last, '13:00', NY));
  } finally {
    await cleanTagged();
  }
});

test('forms: two devices moving one item to different times leave it in one piece', async ({ page }) => {
  await cleanTagged();
  const today = todayIn(NY);
  const monday = addDays(today, 7 - weekdayOf(today) + 1);
  const tuesday = addDays(monday, 1);
  const id = await addClass('pieces', monday, addDays(monday, 28), [[[1], '10:00', '11:00'], [[2], '14:00', '15:00'], [[3], '10:00', '12:00']]);
  const { data: exam } = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: id, kind: 'exam', title: `${TAG} pieces`, due_at: zonedToUtc(monday, '10:00', NY).toISOString(), duration_minutes: 60 }).select('id').single();
  const { data: event } = await service.from('events').insert({ user_id: DEV_USER_ID, title: `${TAG} pieces`, starts_at: zonedToUtc(monday, '18:00', NY).toISOString(), duration_minutes: 60 }).select('id').single();
  try {
    await signIn(page);
    const other = await page.context().newPage();
    const open = async (path: string) => {
      for (const tab of [page, other]) {
        await tab.goto(path);
        await expect(tab.getByLabel('Title', { exact: true })).toHaveValue(`${TAG} pieces`);
      }
    };
    const saveBoth = async (path: string) => {
      for (const tab of [page, other]) {
        await save(tab);
        await expect(tab).not.toHaveURL(new RegExp(path));
      }
    };
    await open(`/coursework/${exam!.id}`);
    await page.getByLabel('Exam date').fill(addDays(monday, 2));
    await other.getByLabel('Exam date').fill(tuesday);
    await other.getByLabel('Start time').fill('14:00');
    await saveBoth('/coursework/');
    const { data: placed } = await service.from('coursework').select('due_at, duration_minutes').eq('id', exam!.id).single();
    sameTime(placed!.due_at, zonedToUtc(tuesday, '14:00', NY));
    expect(placed!.duration_minutes).toBe(60);

    await open(`/events/${event!.id}`);
    await page.getByLabel('Date', { exact: true }).fill(tuesday);
    await other.getByRole('button', { name: 'Weekly' }).click();
    await saveBoth('/events/');
    const { data: weekly } = await service.from('events').select('starts_at, weekdays').eq('id', event!.id).single();
    sameTime(weekly!.starts_at, zonedToUtc(monday, '18:00', NY));
    expect(weekly!.weekdays).toEqual([1]);
  } finally {
    await cleanTagged();
  }
});

test('forms: the same item edited on two devices keeps both edits', async ({ page }) => {
  await cleanTagged();
  const day = addDays(todayIn(NY), 1);
  const at = zonedToUtc(day, '12:00', NY);
  const { data: event } = await service.from('events').insert({ user_id: DEV_USER_ID, title: `${TAG} both`, starts_at: at.toISOString(), duration_minutes: 60 }).select('id').single();
  const { data: work } = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'assignment', title: `${TAG} both`, due_at: at.toISOString() }).select('id').single();
  const { data: sem } = await service.from('semesters').insert({ user_id: DEV_USER_ID, name: `${TAG} both`, start_date: '2028-01-03', end_date: '2028-04-28' }).select('id').single();
  const classId = await addClass('both', day, addDays(day, 60), [[[1], '09:00', '10:00'], [[3], '13:00', '14:00']]);
  try {
    await signIn(page);
    const other = await page.context().newPage();
    const open = async (path: string, label: string) => {
      for (const tab of [page, other]) {
        await tab.goto(path);
        await expect(tab.getByRole('textbox', { name: label, exact: true })).toHaveValue(`${TAG} both`);
      }
    };

    for (const [table, id, field, time] of [['events', event!.id, 'starts_at', 'Start'], ['coursework', work!.id, 'due_at', 'Due time']] as const) await test.step(table, async () => {
      await open(`/${table}/${id}`, 'Title');
      await page.getByLabel(time, { exact: true }).fill('15:00');
      await other.getByLabel('Title', { exact: true }).fill(`${TAG} both, renamed`);
      await save(page);
      await expect(page).not.toHaveURL(new RegExp(id));
      await save(other);
      await expect(other).not.toHaveURL(new RegExp(id));
      const { data } = await service.from(table).select('*').eq('id', id).single();
      expect(data.title).toBe(`${TAG} both, renamed`);
      sameTime(data[field], zonedToUtc(day, '15:00', NY));
    });

    await test.step('classes', async () => {
      await open(`/classes/${classId}/edit`, 'Name');
      const row = async (tab: Page, from: string) => {
        const first = tab.getByRole('group', { name: 'Meeting 1' });
        return (await first.getByLabel('From', { exact: true }).inputValue()) === from ? first : tab.getByRole('group', { name: 'Meeting 2' });
      };
      const nine = await row(page, '09:00');
      await nine.getByLabel('From', { exact: true }).fill('08:00');
      const lab = await row(page, '13:00');
      await lab.getByLabel('From', { exact: true }).fill('11:00');
      await lab.getByLabel('To', { exact: true }).fill('12:00');
      await page.getByLabel('Location', { exact: true }).fill('Snell 108');
      await other.getByRole('textbox', { name: 'Name', exact: true }).fill(`${TAG} both, renamed`);
      await (await row(other, '09:00')).getByRole('button', { name: 'Friday' }).click();
      const one = await row(other, '13:00');
      await one.getByLabel('To', { exact: true }).fill('14:30');
      await save(page);
      await expect(page).not.toHaveURL(/edit/);
      await save(other);
      await expect(other).not.toHaveURL(/edit/);
      const { data } = await service.from('classes').select('name, location').eq('id', classId).single();
      expect(data).toEqual({ name: `${TAG} both, renamed`, location: 'Snell 108' });
      expect(await meetingsOf(classId)).toEqual(['1,5 08:00-10:00', '3 13:00-14:30']);
    });

    await test.step('semesters', async () => {
      await open(`/semesters/${sem!.id}`, 'Name');
      await other.getByRole('textbox', { name: 'Name', exact: true }).fill(`${TAG} both, renamed`);
      await page.getByLabel('Ends').fill('2028-05-05');
      await save(page);
      await expect(page.getByRole('status')).toContainText('Saved.');
      await expect(other.getByLabel('Ends')).toHaveValue('2028-05-05');
      await expect(other.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(`${TAG} both, renamed`);
      await save(other);
      await expect(other.getByRole('status')).toContainText('Saved.');
      const { data } = await service.from('semesters').select('name, end_date').eq('id', sem!.id).single();
      expect(data).toEqual({ name: `${TAG} both, renamed`, end_date: '2028-05-05' });
    });
  } finally {
    await cleanTagged();
  }
});

test('event form: undoing an edit whose answer was lost puts the old value back', async ({ page }) => {
  await cleanTagged();
  const { data: event } = await service.from('events').insert({ user_id: DEV_USER_ID, title: `${TAG} back`, starts_at: new Date().toISOString(), duration_minutes: 60 }).select('id').single();
  try {
    await signIn(page);
    await page.goto(`/events/${event!.id}`);
    const title = page.getByLabel('Title', { exact: true });
    await expect(title).toHaveValue(`${TAG} back`);
    let lost = false;
    await page.route('**/rest/v1/events*', async (r) => {
      if (r.request().method() !== 'PATCH' || lost) return r.fallback();
      lost = true;
      await r.fetch();
      await r.abort('failed');
    });
    await title.fill(`${TAG} back, renamed`);
    await save(page);
    await expect(page.getByRole('alert')).toContainText('Check your connection and try again');
    expect(await tagged('events', 'back, renamed')).toBe(1);
    await title.fill(`${TAG} back`);
    await save(page);
    await expect(page).not.toHaveURL(new RegExp(event!.id));
    expect(await tagged('events', 'back, renamed')).toBe(0);
  } finally {
    await cleanTagged();
  }
});

test('classes: "Add semester" again after a lost answer adds one, and the next one is its own', async ({ page }) => {
  await cleanTagged();
  const fill = async (name: string) => {
    await page.getByRole('textbox', { name: 'Name' }).fill(`${TAG} ${name}`);
    await page.getByLabel('Starts').fill('2028-01-03');
    await page.getByLabel('Ends').fill('2028-04-28');
    await page.getByRole('button', { name: 'Add semester', exact: true }).click();
  };
  try {
    await signIn(page);
    await loseFirstAnswer(page, 'semesters');
    await openSemesterForm(page);
    await fill('spring');
    await expect(page.getByRole('alert')).toContainText('Check your connection and try again');
    expect(await tagged('semesters', 'spring')).toBe(1);
    await page.getByRole('button', { name: 'Add semester', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveCount(0);
    expect(await tagged('semesters', 'spring')).toBe(1);

    await page.unrouteAll();
    await loseFirstAnswer(page, 'semesters');
    await openSemesterForm(page);
    await fill('summer');
    await expect(page.getByRole('alert')).toContainText('Check your connection and try again');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: /options$/ }).click();
    await page.getByRole('button', { name: /Add semester/ }).click();
    await fill('fall');
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveCount(0);
    expect(await tagged('semesters', '')).toBe(3);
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
    await openColorWheel(page);
    await hex.fill('#22aa');
    await hex.press('Enter');
    await expect(hex).toBeVisible();
    await hex.fill('#22aa55');
    await hex.press('Enter');
    await expect(hex).toHaveCount(0);
    await expect(picker.getByRole('button', { name: 'Custom' })).toHaveAttribute('aria-pressed', 'true');

    await picker.getByRole('button', { name: 'Choose a color' }).click();
    await page.getByLabel('Brightness').press('Enter');
    await expect(hex).toHaveCount(0);

    await picker.getByRole('button', { name: 'Choose a color' }).click();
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

test('event form: color is an extra, and tapping the picked color again takes it off', async ({ page }) => {
  const color = async () => (await service.from('events').select('color').eq('user_id', DEV_USER_ID).eq('title', `${TAG} extra color`).single()).data?.color;
  await cleanTagged();
  try {
    await signIn(page);
    await page.goto('/events/new?date=2026-12-10&view=day');
    await page.getByLabel('Title', { exact: true }).fill(`${TAG} extra color`);
    const picker = page.getByRole('group', { name: 'Color' });
    const swatch = (name: string) => picker.getByRole('button', { name });
    await expect(picker).toHaveCount(0);
    await page.getByRole('button', { name: 'Add Color' }).scrollIntoViewIfNeeded();
    await proofShot(page, 'event-color-extra');
    await page.getByRole('button', { name: 'Add Color' }).click();
    await expect(page.getByText('yellow until you pick one')).toBeVisible();
    await expect(swatch('None')).toHaveCount(0);
    await proofShot(page, 'event-color-open');

    await swatch('Parties').click();
    await expect(swatch('Parties')).toHaveAttribute('aria-pressed', 'true');
    await proofShot(page, 'event-color-picked');
    await swatch('Parties').click();
    await expect(swatch('Parties')).toHaveAttribute('aria-pressed', 'false');

    await swatch('Choose a color').click();
    await page.getByLabel('Hex').fill('#22aa55');
    await page.getByRole('button', { name: 'Use this color' }).click();
    await expect(swatch('Custom')).toHaveAttribute('aria-pressed', 'true');
    await proofShot(page, 'event-color-custom');
    await save(page);
    await expect.poll(color).toBe('#22aa55');

    const { data } = await service.from('events').select('id').eq('user_id', DEV_USER_ID).eq('title', `${TAG} extra color`).single();
    await page.goto(`/events/${data!.id}`);
    await swatch('Custom').click();
    await expect(swatch('Custom')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText('yellow until you pick one')).toBeVisible();
    await save(page);
    await expect.poll(color).toBeNull();
  } finally {
    await cleanTagged();
  }
});

test('class form: tapping the picked color again goes back to the automatic one, and keeps the custom one to pick again', async ({ page }) => {
  await cleanTagged();
  try {
    const id = await addClass('custom color', '2026-09-08', '2026-12-10', []);
    await service.from('classes').update({ color: '#aa3377' }).eq('id', id);
    const stored = async () => (await service.from('classes').select('color').eq('id', id).single()).data?.color;
    await signIn(page);
    await page.goto(`/classes/${id}/edit`);
    const swatch = (name: string) => page.getByRole('group', { name: 'Color' }).getByRole('button', { name });
    await expect(swatch('Custom')).toHaveAttribute('aria-pressed', 'true');
    await proofShot(page, 'class-color-custom');
    await swatch('Custom').click();
    await expect(swatch('Custom')).toHaveAttribute('aria-pressed', 'false');
    await expect(swatch('Automatic')).toHaveAttribute('aria-pressed', 'true');
    await proofShot(page, 'class-color-automatic');
    await swatch('Custom').click();
    await expect(swatch('Automatic')).toHaveAttribute('aria-pressed', 'false');
    await swatch('Parties').click();
    await swatch('Parties').click();
    await expect(swatch('Automatic')).toHaveAttribute('aria-pressed', 'true');
    await save(page);
    const others = (await service.from('classes').select('color').eq('user_id', DEV_USER_ID).neq('id', id)).data!.map((c) => c.color);
    await expect.poll(async () => PRESETS.filter((p) => !others.includes(p))[0] === await stored()).toBe(true);
  } finally {
    await cleanTagged();
  }
});

test('settings: a color saved there is ready to pick on an event', async ({ page }) => {
  await cleanTagged();
  try {
    await signIn(page);
    await page.goto('/settings');
    const add = page.getByRole('button', { name: 'Add a color' });
    await add.click();
    await page.getByLabel('Hex').fill('#22aa55');
    await page.getByLabel('Name to save this color as').fill('parties');
    await page.getByRole('button', { name: 'Save color' }).click();
    await expect(page.getByRole('alert')).toHaveText('You already have a color named Parties.');
    await page.route('**/rest/v1/saved_colors*', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { message: 'boom' } }) : route.fallback()));
    await page.getByRole('button', { name: 'Save color' }).click();
    await expect(page.getByRole('alert')).toHaveText('Couldn’t save this color. Check your connection and try again.');
    await page.unrouteAll();
    await page.getByLabel('Name to save this color as').fill(`${TAG} mint`);
    await page.getByRole('button', { name: 'Save color' }).scrollIntoViewIfNeeded();
    await proofShot(page, 'settings-add-color');
    await page.getByRole('button', { name: 'Save color' }).click();
    await expect(page.getByLabel('Hex')).toHaveCount(0);
    await expect(add).toBeFocused();
    await expect(page.getByRole('button', { name: `Remove ${TAG} mint` })).toBeVisible();
    await proofShot(page, 'settings-color-added');
    const { data } = await service.from('saved_colors').select('hex').eq('user_id', DEV_USER_ID).eq('name', `${TAG} mint`);
    expect(data).toEqual([{ hex: '#22aa55' }]);

    await page.goto('/events/new');
    await page.getByRole('button', { name: 'Add Color' }).click();
    const mint = page.getByRole('group', { name: 'Color' }).getByRole('button', { name: `${TAG} mint` });
    await mint.click();
    await expect(mint).toHaveAttribute('aria-pressed', 'true');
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
    await page.getByRole('button', { name: 'Add Color' }).press('Enter');
    const toggle = page.getByRole('group', { name: 'Color' }).getByRole('button', { expanded: false });
    await expect(toggle).toBeFocused();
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

test('forms: emptying an extra field to type something else keeps the field and the caret', async ({ page }) => {
  const TITLE = 'E2E emptied field';
  const starts = zonedToUtc(addDays(todayIn('America/New_York'), 2), '15:00', 'America/New_York').toISOString();
  const [{ data: event }, { data: work }, { data: cls }] = await Promise.all([
    service.from('events').insert({ user_id: DEV_USER_ID, title: TITLE, starts_at: starts, location: 'Old room', notes: 'Old notes', link: 'https://old.example' }).select('id').single().throwOnError(),
    service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'assignment', title: TITLE, due_at: starts, details: 'Old details' }).select('id').single().throwOnError(),
    service.from('classes').select('semester_id, start_date, end_date').eq('id', CS_ID).single().throwOnError(),
  ]);
  const { data: solo } = await service.from('classes').insert({ user_id: DEV_USER_ID, ...cls!, name: TITLE, teacher: 'Old teacher' }).select('id').single().throwOnError();
  await service.from('class_patterns').insert([
    { user_id: DEV_USER_ID, class_id: solo!.id, kind: 'meeting', weekdays: [1], start_time: '09:00', end_time: '10:00' },
    { user_id: DEV_USER_ID, class_id: solo!.id, kind: 'office_hours', weekdays: [2], start_time: '09:00', end_time: '10:00', location: 'Old office' },
  ]).throwOnError();
  const retype = async (label: string, text: string, field = page.getByRole('textbox', { name: label, exact: true })) => {
    await field.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await expect(field).toBeFocused();
    await proofShot(page, `emptied-${label.toLowerCase().replace(/\W+/g, '-')}`);
    await page.keyboard.type(text);
    await expect(field).toHaveValue(text);
  };
  const save = async () => {
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
  };
  try {
    await signIn(page);
    await page.goto(`/events/${event!.id}`);
    await retype('Location', 'New room');
    await retype('Notes', 'New notes');
    await retype('Link', 'https://new.example');
    await save();
    expect((await service.from('events').select('location, notes, link').eq('id', event!.id).single()).data).toEqual({ location: 'New room', notes: 'New notes', link: 'https://new.example' });

    await page.goto(`/coursework/${work!.id}`);
    await retype('Details', 'New details');
    await save();
    expect((await service.from('coursework').select('details').eq('id', work!.id).single()).data).toEqual({ details: 'New details' });

    await page.goto(`/classes/${solo!.id}/edit`);
    await retype('Teacher’s name', 'New teacher');
    await retype('Location', 'New office', page.getByRole('group', { name: 'Office hours 1' }).getByLabel('Location'));
    await save();
    expect((await service.from('classes').select('teacher, class_patterns(kind, location)').eq('id', solo!.id).single()).data)
      .toMatchObject({ teacher: 'New teacher', class_patterns: expect.arrayContaining([{ kind: 'office_hours', location: 'New office' }]) });
  } finally {
    await service.from('events').delete().eq('user_id', DEV_USER_ID).eq('title', TITLE);
    await service.from('coursework').delete().eq('user_id', DEV_USER_ID).eq('title', TITLE);
    await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', TITLE);
  }
});
