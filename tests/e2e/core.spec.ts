import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { makePdf } from '../fixtures/make-pdf';

// Core flows at phone (390px) and laptop (1280px) widths. Runs as the seeded dev user; every test cleans up after itself.
const DEV_USER_ID = '11111111-1111-1111-1111-111111111111';
const service = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const TITLE = 'E2E study session';

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill('dev@penciled.local');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.month')).toBeVisible();
}

const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;

async function openAddSheet(page: Page) {
  if (phone(page)) await page.locator('.fab').click();
  else await page.getByRole('button', { name: /Add anything/ }).click();
  await expect(page.getByLabel('Quick add')).toBeFocused();
}

test.beforeEach(async () => {
  // No auto Canvas sync on open, and nothing left over from an earlier failed run.
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
});

test('sign in and move around the calendar', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page).toHaveURL(/view=week/);
  await page.getByRole('button', { name: 'Day', exact: true }).click();
  await expect(page).toHaveURL(/view=day/);

  await page.getByRole('button', { name: 'Next' }).click();
  const today = page.getByRole('button', { name: 'Today', exact: true });
  await expect(today).toBeVisible();
  await today.click();
  await expect(today).toBeHidden();

  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.locator('.month')).toBeVisible();

  // Every destination opens.
  for (const [name, heading] of [['Classes', 'Classes'], [/^Inbox/, 'Inbox'], ['Settings', 'Settings']] as const) {
    await page.getByRole('link', { name }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
  await page.getByRole('link', { name: 'Calendar' }).first().click();
  await expect(page.locator('.month')).toBeVisible();
});

test('add, edit, complete and delete an item', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await signIn(page);

  await test.step('add with a sentence', async () => {
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(`${TITLE} tomorrow 3pm`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast')).toContainText(`Added ${TITLE}`);
  });

  await test.step('open it from the toast and edit it', async () => {
    await page.locator('.toast').getByRole('button', { name: new RegExp(`Added ${TITLE}`) }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText(TITLE);
    await sheet.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Title').fill(`${TITLE} edited`);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first()).toBeVisible();
  });

  await test.step('mark it done', async () => {
    await page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark done' }).click();
    // The item turns gray; no toast or Undo for done.
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} edited.*done`) }).first()).toBeVisible();
    await expect(page.locator('.toast')).toHaveCount(0);
    await page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first().click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Mark not done' })).toBeVisible();
  });

  await test.step('Cancel asks before dropping unsaved changes', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Title').fill(`${TITLE} not saved`);
    page.removeAllListeners('dialog');
    let asked = '';
    page.once('dialog', (d) => ((asked = d.message()), void d.dismiss()));
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => asked).toContain('without saving');
    await expect(page).toHaveURL(/\/events\//);
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).not.toHaveURL(/\/events\//);
    page.on('dialog', (d) => d.accept());
  });

  await test.step('delete it', async () => {
    const popup = page.getByRole('dialog');
    if (!(await popup.isVisible())) await page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first().click();
    await popup.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: /Delete event/ }).click();
    // The form navigates back only after the delete went through.
    await expect(page).not.toHaveURL(/\/events\//);
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} edited`) })).toHaveCount(0);
    const { count } = await service.from('events').select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
    expect(count).toBe(0);
  });
});

test('review list: reject, undo, reject all', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  // A fresh Canvas state, so Sync now finds the 8 built-in sample items.
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID);
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).not('canvas_assignment_id', 'is', null);
  await service.from('canvas_courses').delete().eq('user_id', DEV_USER_ID);
  await signIn(page);

  await page.getByRole('link', { name: 'Settings' }).first().click();
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Synced' })).toContainText('8 new');
  // New Inbox items get a notification that leaves on its own when its View button's countdown (6 seconds) runs out.
  const notice = page.locator('.toast').filter({ hasText: 'in your Inbox' });
  await expect(notice).toContainText('8 new items in your Inbox');
  await expect(notice.getByRole('button', { name: 'View' })).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(notice).toHaveCount(0, { timeout: 10_000 });

  await page.getByRole('link', { name: /^Inbox/ }).first().click();
  const cards = page.locator('.review-item');
  await expect(cards).toHaveCount(8);

  await cards.first().getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(cards).toHaveCount(7);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(cards).toHaveCount(8);

  await page.getByRole('button', { name: 'Reject all' }).click();
  await expect(page.getByText('All caught up')).toBeVisible();
  await expect(page.getByRole('button', { name: /Check Canvas now/ })).toBeVisible();
});

test('settings, scratch pad and keyboard add', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await signIn(page);

  await test.step('scratch pad saves as you type', async () => {
    if (phone(page)) await page.getByRole('button', { name: 'Scratch pad' }).click();
    else await page.getByRole('button', { name: 'Scratch pad' }).click();
    const pad = page.getByRole('dialog').getByLabel('Scratch pad');
    const before = await pad.inputValue();
    await pad.press('End');
    await pad.pressSequentially(' e2e');
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
    await pad.fill(before);
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  });

  if (phone(page)) {
    await test.step('phone: the scratch pad types on the notebook keyboard and sits above it', async () => {
      await page.getByRole('button', { name: 'Scratch pad' }).tap();
      const pad = page.getByRole('dialog').getByLabel('Scratch pad');
      const keys = page.locator('.phone-keys');
      await expect(keys).toBeVisible();
      await expect(pad).toHaveAttribute('inputmode', 'none');
      const before = await pad.inputValue();
      for (const k of ['space', 'z', 'q', 'add', 'j']) await keys.locator(`[data-k="${k}"], [data-ch="${k}"]`).tap();
      // After a sentence end the keyboard capitalizes the next letter, like iOS.
      const zq = /[.!?]$/.test(before) ? 'Zq' : 'zq';
      await expect(pad).toHaveValue(new RegExp(`^${before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ${zq}\\nJ$`));
      await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
      const padBottom = (await pad.boundingBox())!.y + (await pad.boundingBox())!.height;
      expect(padBottom).toBeLessThanOrEqual((await keys.boundingBox())!.y);
      await pad.fill(before);
      await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
      await expect(keys).toHaveCount(0);
    });
  }

  if (!phone(page)) {
    await test.step('N opens the add sheet; only its × closes it', async () => {
      await page.keyboard.press('n');
      await expect(page.getByLabel('Quick add')).toBeFocused();
      await page.keyboard.press('Escape');
      await page.mouse.click(8, 8); // the backdrop
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  }

  await test.step('settings sections and the subscription link', async () => {
    await page.getByRole('link', { name: 'Settings' }).first().click();
    for (const name of ['Canvas', 'Other apps', 'Calendar subscription', 'Preferences']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    await page.getByRole('button', { name: 'Create subscription link' }).click();
    await expect(page.locator('#ics .secret')).toContainText('/api/ics');
    await expect(page.getByLabel('Time zone')).toHaveValue('America/New_York');
  });
});

const NY = 'America/New_York';
const WORK = 'E2E due item';
const firstClassId = async () => (await service.from('classes').select('id').eq('user_id', DEV_USER_ID).order('name').limit(1).single()).data!.id;
const cleanWork = () => service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', `${WORK}%`);

test('Due soon drops what you mark done and gets it back when undone', async ({ page }) => {
  await cleanWork();
  const tomorrow = addDays(todayIn(NY), 1);
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at: zonedToUtc(tomorrow, '23:59', NY).toISOString(), source: 'manual' });
  try {
    await signIn(page);
    const due = page.getByRole('region', { name: 'Due soon' });
    await due.getByRole('button', { name: new RegExp(WORK) }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark done' }).click();
    await expect(due.getByRole('button', { name: new RegExp(WORK) })).toHaveCount(0);

    // Undone from the calendar, it's back in Due soon.
    await page.goto(`/?view=day&date=${tomorrow}`);
    await page.getByRole('button', { name: new RegExp(`${WORK}.*done`) }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark not done' }).click();
    await page.goto(`/?view=month&date=${tomorrow}`);
    await expect(page.getByRole('region', { name: 'Due soon' }).getByRole('button', { name: new RegExp(WORK) })).toBeVisible();
  } finally {
    await cleanWork();
  }
});

test('week view: 11:59pm work stays on its day, overnight and multi-day events', async ({ page }) => {
  test.skip(phone(page), 'the hour grid is the laptop week view');
  await cleanWork();
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  const today = todayIn(NY);
  const ev = (title: string, date: string, time: string, duration_minutes: number) =>
    ({ user_id: DEV_USER_ID, title, starts_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes, repeat: 'once' as const, weekdays: [], source: 'manual' as const });
  await service.from('events').insert([ev(`${TITLE} overnight`, today, '23:59', 60), ev(`${TITLE} trip`, today, '09:00', 3 * 1440)]);
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'exam', title: WORK, due_at: zonedToUtc(today, '23:59', NY).toISOString(), duration_minutes: 120, source: 'manual' });
  try {
    await signIn(page);
    // The day after today may fall in next week; day view on each side keeps this independent of the weekday.
    await page.goto(`/?view=day&date=${today}`);
    await expect(page.locator('.hg-block', { hasText: WORK })).toHaveCount(1);
    await expect(page.locator('.hg-block', { hasText: `${TITLE} overnight` })).toHaveCount(1);
    await expect(page.locator('.hg-span', { hasText: `${TITLE} trip` })).toHaveCount(1);
    // The exam ends with its day: its block's bottom is the grid's bottom, not past it.
    const [block, body] = await Promise.all([page.locator('.hg-block', { hasText: WORK }).boundingBox(), page.locator('.hg-body').boundingBox()]);
    expect(block!.y + block!.height).toBeLessThanOrEqual(body!.y + body!.height + 1);
    await page.goto(`/?view=day&date=${addDays(today, 1)}`);
    await expect(page.locator('.hg-block', { hasText: WORK })).toHaveCount(0);
    await expect(page.locator('.hg-block.cont-before', { hasText: `${TITLE} overnight` })).toHaveCount(1);
  } finally {
    await cleanWork();
    await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  }
});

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

test('new class from its syllabus: the tile opens a filled form, Save attaches the file and queues its dates', async ({ page }) => {
  const NAME = 'ZZZZ 9999 E2E Physics';
  const cleanup = async () => {
    const { data } = await service.from('classes').select('id').eq('user_id', DEV_USER_ID).eq('name', NAME);
    for (const { id } of data ?? []) await service.storage.from('syllabi').remove([`${DEV_USER_ID}/${id}/e2e-syllabus.pdf`]);
    await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME); // cascades its patterns and review items
  };
  await cleanup();
  const pdf = makePdf([
    `${NAME} - Spring 2027`, 'Instructor: Dr. Test Person', 'Email: t.person@example.edu',
    'Lectures: MWF 10:30-11:35am in Snell Library 108', 'Office Hours: Thursdays 3-4pm in Dana 112', 'Midterm 1: February 18 at 6:00pm',
  ]);
  try {
    await signIn(page);
    // Dropped (here: chosen) on the Classes page's syllabus tile, it opens the New class form and fills it in.
    await page.goto('/classes');
    await page.locator('.notebook-add input[type=file]').setInputFiles({ name: 'e2e-syllabus.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) });
    await expect(page).toHaveURL(/\/classes\/new\?semester=/);
    await expect(page.locator('.syllabus-drop-status')).toContainText('Filled in from e2e-syllabus.pdf');
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(NAME);
    await expect(page.getByPlaceholder('Building and room')).toHaveValue('Snell Library 108');
    await expect(page.getByLabel('Teacher’s name')).toHaveValue('Dr. Test Person');
    await expect(page.getByRole('group', { name: 'Office hours 1' }).getByLabel('Location')).toHaveValue('Dana 112');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
    await expect(page.getByRole('link', { name: 'e2e-syllabus.pdf' })).toBeVisible();
    const { data: cls } = await service.from('classes').select('id, class_patterns(kind, weekdays)').eq('user_id', DEV_USER_ID).eq('name', NAME).single();
    expect(cls!.class_patterns).toEqual(expect.arrayContaining([{ kind: 'meeting', weekdays: [1, 3, 5] }, { kind: 'office_hours', weekdays: [4] }]));
    // The exam goes to the review list in the background, never straight onto the calendar.
    await expect.poll(async () => (await service.from('review_items').select('kind').eq('class_id', cls!.id).eq('source', 'syllabus')).data?.map((r) => r.kind)).toEqual(['coursework_new']);
    // Back on Classes, its notebook shows the course code over the title.
    await page.getByRole('link', { name: 'Classes', exact: true }).first().click();
    await expect(page.locator('a.notebook', { hasText: 'E2E Physics' })).toContainText('ZZZZ 9999');
  } finally {
    await cleanup();
  }
});

test('light and dark: light by default, the choice follows the account', async ({ page }) => {
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
  try {
    await signIn(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await openAddSheet(page);
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Class' })).toHaveCount(0); // classes are added on Classes
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await page.getByRole('link', { name: 'Settings' }).first().click();
    await page.getByRole('group', { name: 'Appearance' }).getByRole('button', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(async () => (await service.from('profiles').select('theme').eq('user_id', DEV_USER_ID).single()).data?.theme).toBe('dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  } finally {
    await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
  }
});

// iOS 26 colors the status bar from the fixed element at the middle of the top edge (WebKit hit-tests it ignoring
// pointer-events), reading its color only in a frame where a fixed element goes in or out, then fading over 0.1s, linear.
// That element must always be .status-tint: the page color, and the dimmed page color while the dim (.dim) is in, already
// switched in the frame the dim goes in or out, while the dim fades over the same 0.1s, linear (src/components/dim.ts).
async function topEdgeColor(page: Page) {
  return page.evaluate(() => {
    const ignore = document.createElement('style');
    ignore.textContent = '* { pointer-events: auto !important; }';
    document.head.append(ignore);
    const hit = document.elementFromPoint(innerWidth / 2, 4);
    ignore.remove();
    return hit?.classList.contains('status-tint') ? getComputedStyle(hit).backgroundColor : `hit ${hit?.className}`;
  });
}

test('the status bar is the page color, and dims with a popup', async ({ page }) => {
  await signIn(page);
  const paper = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await topEdgeColor(page)).toBe(paper);

  // Nothing is stacked above the strip, and it paints nothing.
  const above = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => !el.classList.contains('status-tint') && Number(getComputedStyle(el).zIndex) >= 2147483647).length,
  );
  expect(above).toBe(0);
  await expect(page.locator('.status-tint')).toHaveCSS('background-clip', 'text');
  // WebKit skips edge elements 10px tall or less.
  expect((await page.locator('.status-tint').boundingBox())!.height).toBeGreaterThan(12);

  // The strip has no transition (WebKit reads its color in the very frame it changes), even with reduced motion.
  await expect(page.locator('.status-tint')).toHaveCSS('transition-duration', '0s');

  const dimmed = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--paper-dimmed)';
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  expect(dimmed).not.toBe(paper);
  // Note the strip's color, and whether a popup is still up, at the moment each dim goes in (before any frame).
  await page.evaluate(() => {
    const strip = document.querySelector('.status-tint')!;
    const seen: string[] = ((window as unknown as { dimLog: string[] }).dimLog = []);
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes)
          if (n instanceof HTMLElement && n.classList.contains('dim')) {
            const a = getComputedStyle(n);
            seen.push(`${n.className} strip ${getComputedStyle(strip).backgroundColor} fade ${a.animationDuration} ${a.animationTimingFunction} popup ${!!document.querySelector('.modal')}`);
          }
    }).observe(document.body, { childList: true });
  });
  const dimLog = () => page.evaluate(() => (window as unknown as { dimLog: string[] }).dimLog);

  // The dim goes in a couple of frames after the popup, in a frame of its own (dim.ts).
  await openAddSheet(page);
  await expect.poll(dimLog).toEqual([`dim strip ${dimmed} fade 0.1s linear popup true`]);
  expect(await topEdgeColor(page)).toBe(dimmed);

  // Closing: the dim clears at once, with the status bar, even while the phone's sheet is still sliding down.
  await page.locator('.modal .close').click();
  await expect.poll(dimLog).toHaveLength(2);
  expect((await dimLog())[1]).toBe(`dim out strip ${paper} fade 0.1s linear popup ${phone(page)}`);
  expect(await topEdgeColor(page)).toBe(paper);
  await expect(page.locator('.modal')).toHaveCount(0);
  await expect(page.locator('.dim')).toHaveCount(0);
  expect(await topEdgeColor(page)).toBe(paper);

  // Reduced motion shortens every animation and transition to 1ms, but not these: the status bar still fades over 0.1s.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.status-tint')).toHaveCSS('transition-duration', '0s');
  await openAddSheet(page);
  await expect.poll(async () => (await dimLog())[2]).toBe(`dim strip ${dimmed} fade 0.1s linear popup true`);
  await page.locator('.modal .close').click();
  await expect(page.locator('.dim')).toHaveCount(0);
  expect(await topEdgeColor(page)).toBe(paper);
});
