import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { clearPadTabs, CS_ID, DEV_USER_ID, firstNote, item, openAddSheet, OTHER_EMAIL, OTHER_USER_ID, phone, proofShot, service, signIn } from './helpers';
import { controlTime, followRequests, letTimePass, outboxSent } from './quiet';

const TITLE = 'E2E quick';
const NOTE = 'E2E pad';
const REVIEW_KEY = 'canvas:e2e-quick-add-';

test.use({ serviceWorkers: 'block' });

const events = async (tag = '', userId = DEV_USER_ID) =>
  ((await service.from('events').select('title').eq('user_id', userId).ilike('title', `${TITLE}%${tag}%`)).data ?? []).map((e) => e.title);
const mainToast = (page: Page) => page.locator('.toast').filter({ hasNotText: 'Inbox' });

function gate() {
  let open = () => {};
  const passed = new Promise<void>((r) => (open = r));
  return { open: () => open(), passed };
}

async function quickAdd(page: Page, text: string) {
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill(text);
  await page.getByLabel('Quick add').press('Enter');
}

const onQuickAdd = (page: Page, answer: (route: Route) => Promise<unknown>) =>
  page.route('**/api/quick-add', async (route) => void (await answer(route)), { times: 1 });

const openPad = (page: Page) => page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true }).click();

async function signOut(page: Page) {
  await page.getByRole('link', { name: 'Settings' }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
}

async function signInAsOther(page: Page) {
  await page.getByLabel('Email').fill(OTHER_EMAIL);
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.app')).toBeVisible();
}

async function cleanUp() {
  await clearPadTabs();
  for (const id of [DEV_USER_ID, OTHER_USER_ID]) await service.from('events').delete().eq('user_id', id).ilike('title', `${TITLE}%`);
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID).like('external_key', `${REVIEW_KEY}%`);
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
}
test.beforeEach(cleanUp);
test.afterEach(cleanUp);

test('a quick add still on its way at sign-out never reaches the next user', async ({ page, context }) => {
  await controlTime(page);
  await signIn(page);
  const { open, passed } = gate();
  await onQuickAdd(page, async (r) => (await passed, r.abort('failed')));
  const sent = page.waitForRequest('**/api/quick-add');
  await quickAdd(page, `${TITLE} secret tomorrow 3pm`);
  await sent;
  await signOut(page);
  await signInAsOther(page);
  await page.getByRole('link', { name: 'Calendar' }).filter({ visible: true }).click();
  await expect(page.locator('.month')).toBeVisible();

  const dropped = page.waitForEvent('requestfailed');
  open();
  await dropped;
  await letTimePass(page, 500);
  await expect(page.getByText(`${TITLE} secret`)).toHaveCount(0);
  await context.setOffline(true);
  await expect(page.locator('.offline-tag').filter({ visible: true })).toBeVisible();
  await context.setOffline(false);
  await expect(page.locator('.offline-tag')).toHaveCount(0);
  await outboxSent(page);
  await letTimePass(page, 1500);
  await page.waitForTimeout(1500);
  await expect(page.getByText(`${TITLE} secret`)).toHaveCount(0);
  expect(await events('', OTHER_USER_ID)).toEqual([]);
});

test('a quick add still on its way when the app reloads goes in once, and no other tab sends it too', async ({ page, context }) => {
  await controlTime(page);
  await signIn(page);
  await onQuickAdd(page, () => new Promise(() => {}));
  const asked = page.waitForRequest('**/api/quick-add');
  await quickAdd(page, `${TITLE} reload tomorrow 3pm`);
  await asked;

  const other = await context.newPage();
  const sentTwice: string[] = [];
  other.on('request', (r) => r.url().endsWith('/api/quick-add') && sentTwice.push(r.url()));
  followRequests(other);
  await other.goto('/');
  await expect(other.locator('.month')).toBeVisible();
  await outboxSent(other);
  await letTimePass(other, 1000);
  await other.waitForTimeout(1000);
  expect(sentTwice).toEqual([]);
  await other.close();

  expect(await events('reload')).toEqual([]);
  await page.reload();
  await expect(mainToast(page)).toContainText(`Added ${TITLE} reload`);
  await mainToast(page).hover();
  await proofShot(page, 'quick-add-after-reload');
  expect(await events('reload')).toEqual([`${TITLE} reload`]);
  await page.reload();
  await expect(page.locator('.month')).toBeVisible();
  await outboxSent(page);
  await letTimePass(page, 1000);
  expect(await events('reload')).toEqual([`${TITLE} reload`]);
});

test('a waiting quick add the server keeps failing on lets the next one in, and can be brought back', async ({ page, context }) => {
  await signIn(page);
  await page.route('**/api/quick-add', (r) =>
    (r.request().postDataJSON() as { text: string }).text.includes('stuck') ? r.fulfill({ status: 500, json: { error: 'Something went wrong' } }) : r.continue());
  await context.setOffline(true);
  await quickAdd(page, `${TITLE} stuck tomorrow 3pm`);
  await expect(mainToast(page)).toContainText('Waiting to add');
  await quickAdd(page, `${TITLE} behind tomorrow 5pm`);
  await expect(mainToast(page)).toContainText('behind');
  const tried = page.waitForResponse('**/api/quick-add');
  await context.setOffline(false);
  await tried;
  expect(await events('behind')).toEqual([]);
  for (let i = 0; i < 2; i++) {
    await outboxSent(page);
    const again = page.waitForResponse('**/api/quick-add');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await again;
  }
  await expect.poll(() => events('behind')).toEqual([`${TITLE} behind`]);
  expect(await events('stuck')).toEqual([]);
  await expect(mainToast(page).filter({ hasText: `Couldn’t add “${TITLE} stuck tomorrow 3pm” yet: Something went wrong` })).toBeVisible();
  await expect(mainToast(page).filter({ hasText: `Added ${TITLE} behind` })).toBeVisible();
  await mainToast(page).filter({ hasText: 'stuck' }).hover();
  await proofShot(page, 'quick-add-set-aside-notice');

  await page.reload();
  await openAddSheet(page);
  const dialog = page.getByRole('dialog');
  await page.getByLabel('Quick add').fill('Half typed');
  await expect(dialog.getByRole('alert')).toContainText(`Couldn’t add “${TITLE} stuck tomorrow 3pm” yet: Something went wrong`);
  await proofShot(page, 'quick-add-set-aside');
  await page.unroute('**/api/quick-add');
  await dialog.getByRole('button', { name: 'Bring it back' }).click();
  await expect(page.getByLabel('Quick add')).toHaveValue(`${TITLE} stuck tomorrow 3pm`);
  await expect(dialog.getByRole('alert')).toHaveText(/^Not added yet: “Half typed”/);
  await page.getByLabel('Quick add').press('Enter');
  await expect(page.getByLabel('Quick add')).toHaveValue('Half typed');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(mainToast(page)).toContainText(`Added ${TITLE} stuck`);
  expect(await events('stuck')).toEqual([`${TITLE} stuck`]);
});

test('a waiting quick add that can’t go in is handed back from its notification', async ({ page, context }) => {
  await signIn(page);
  await context.setOffline(true);
  await quickAdd(page, `${TITLE} feb 30 at 3pm`);
  await expect(mainToast(page)).toContainText('Waiting to add');
  await context.setOffline(false);
  await expect(mainToast(page)).toContainText(`Couldn’t add “${TITLE} feb 30 at 3pm”: There’s no February 30, so nothing was added.`);
  await mainToast(page).hover();
  await proofShot(page, 'quick-add-handed-back');
  await mainToast(page).getByRole('button', { name: 'Bring it back' }).click();
  await expect(page.getByLabel('Quick add')).toHaveValue(`${TITLE} feb 30 at 3pm`);
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('There’s no February 30, so nothing was added.');
  await expect(mainToast(page)).toHaveCount(0);
  expect(await events()).toEqual([]);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openAddSheet(page);
  await expect(page.getByLabel('Quick add')).toHaveValue(`${TITLE} feb 30 at 3pm`);
});

test('a sentence brought back is read as of when it was first typed', async ({ page, context }) => {
  await signIn(page);
  const sent: { text: string; typedAt?: string }[] = [];
  page.on('request', (r) => r.url().endsWith('/api/quick-add') && sent.push(r.postDataJSON() as { text: string; typedAt?: string }));
  await context.setOffline(true);
  await quickAdd(page, `${TITLE} typed tomorrow 3pm`);
  await expect(mainToast(page)).toContainText('Waiting to add');
  await onQuickAdd(page, (r) => r.fulfill({ status: 422, json: { error: 'Nope.' } }));
  await context.setOffline(false);
  await mainToast(page).getByRole('button', { name: 'Bring it back' }).click();
  await page.getByLabel('Quick add').press('Enter');
  await expect(mainToast(page)).toContainText(`Added ${TITLE} typed`);
  expect(sent).toHaveLength(2);
  expect(sent[1].typedAt).toBe(sent[0].typedAt);
});

test('a day that doesn’t exist or an end before the start is said, not guessed', async ({ page }) => {
  await signIn(page);
  const field = page.getByLabel('Quick add');
  const alert = page.getByRole('dialog').getByRole('alert');
  await quickAdd(page, `${TITLE} dentist Feb 30 at 3pm`);
  await expect(alert).toHaveText('There’s no February 30, so nothing was added.');
  await expect(field).toHaveValue(`${TITLE} dentist Feb 30 at 3pm`);
  await proofShot(page, 'quick-add-no-such-day');
  await field.fill(`${TITLE} study from 5pm to 3pm tomorrow`);
  await field.press('Enter');
  await expect(alert).toHaveText('That ends before it starts, so nothing was added.');
  await proofShot(page, 'quick-add-backwards');
  expect(await events()).toEqual([]);
  await field.fill(`${TITLE} study from 10pm to 2am tomorrow`);
  await field.press('Enter');
  await expect(mainToast(page)).toContainText(`Added ${TITLE} study`);
  const { data } = await service.from('events').select('duration_minutes').eq('user_id', DEV_USER_ID).ilike('title', `${TITLE}%`).single();
  expect(data?.duration_minutes).toBe(240);
});

const tapTwice = async (page: Page, button: Locator) => {
  const { x, y, width, height } = (await button.boundingBox())!;
  const at = [x + width / 2, y + height / 2] as const;
  if (!phone(page)) return page.mouse.dblclick(...at, { delay: 20 });
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(80);
  await page.touchscreen.tap(...at);
};
const tapsOnPage = (page: Page) => page.evaluate(() => {
  const taps: string[] = [];
  Object.assign(window, { taps });
  document.addEventListener('click', (e) => (e.target as Element).closest('.app, .modal') && taps.push((e.target as Element).outerHTML.slice(0, 80)), true);
});
const taps = (page: Page) => page.evaluate(() => (window as unknown as { taps: string[] }).taps);

test('a double tap on Undo takes the add back once and never reaches the page under it', async ({ page }) => {
  await controlTime(page);
  await signIn(page);
  await quickAdd(page, `${TITLE} twice tomorrow 3pm`);
  await expect(mainToast(page)).toContainText(`Added ${TITLE} twice`);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await tapsOnPage(page);
  await tapTwice(page, mainToast(page).getByRole('button', { name: 'Undo' }));
  await expect.poll(() => events('twice')).toEqual([]);
  expect(await taps(page)).toEqual([]);
  await page.clock.runFor(600);
  await page.locator('.cal-h1').click();
  expect(await taps(page)).toHaveLength(1);
  await expect(page.locator('.tap-shield')).toHaveCount(0);
});

test('a second tap that lands the moment Undo is pressed is caught too', async ({ page }) => {
  await signIn(page);
  await quickAdd(page, `${TITLE} at once tomorrow 3pm`);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const under = await mainToast(page).getByRole('button', { name: 'Undo' }).evaluate((undo: HTMLElement) => {
    const { x, y, width, height } = undo.getBoundingClientRect();
    undo.click();
    return document.elementFromPoint(x + width / 2, y + height / 2)?.className;
  });
  expect(under).toBe('tap-shield');
  await expect.poll(() => events('at once')).toEqual([]);
});

test('a double tap on Undo with several days asks which one, and undoes none of them', async ({ page }) => {
  await controlTime(page);
  await signIn(page);
  await quickAdd(page, `add ${TITLE} pick tomorrow 6pm; add ${TITLE} pick in 3 days 6pm`);
  const undo = mainToast(page).locator('.toast-action');
  await expect(undo).toHaveText('Undo');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await tapTwice(page, undo);
  await expect(mainToast(page)).toContainText('Undo which day?');
  await letTimePass(page, 700);
  expect(await events('pick')).toHaveLength(2);
  await undo.click();
  await expect.poll(() => events('pick')).toEqual([]);
});

test('the next user never sees the last one’s Inbox count, notice or announcements', async ({ page }) => {
  await controlTime(page);
  const { error } = await service.from('review_items').insert(
    [1, 2, 3].map((n) => ({
      user_id: DEV_USER_ID, source: 'canvas', kind: 'coursework_new', class_id: CS_ID, external_key: `${REVIEW_KEY}${n}`, fingerprint: `${REVIEW_KEY}${n}`,
      payload: { title: `${TITLE} review ${n}`, kind: 'assignment', class_id: CS_ID, due_at: new Date().toISOString() },
    })),
  );
  expect(error).toBeNull();
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      if (!document.querySelector('.app')) return;
      for (const el of document.querySelectorAll('.badge, .toasts, [aria-live]')) if (el.textContent) seen.push(el.textContent);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  const live = page.locator('body > .sr-only[aria-live]');
  await signIn(page);
  await expect(page.locator('.toast')).toContainText('waiting in your Inbox');
  await expect(live).toContainText('waiting in your Inbox');
  const devs = gate();
  const others = gate();
  let held = devs;
  await page.route('**/rest/v1/review_items*', async (r) => {
    const { passed } = held;
    held = others;
    await passed;
    await r.continue();
  });
  const asked = page.waitForRequest('**/rest/v1/review_items*');
  await page.evaluate(() => window.dispatchEvent(new Event('penciled:data-changed')));
  await asked;
  if (phone(page)) await page.clock.runFor(6_000);
  await signOut(page);
  await expect(live).toHaveText('');
  await page.evaluate(() => ((window as unknown as { seen: string[] }).seen.length = 0));
  const askedByOther = page.waitForRequest('**/rest/v1/review_items*');
  await signInAsOther(page);
  await askedByOther;
  await page.clock.runFor(500);
  devs.open();
  await (await asked).response();
  await page.clock.runFor(500);
  others.open();
  await letTimePass(page, 500);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen.filter((t) => /Inbox|^\d+$/.test(t)))).toEqual([]);
});

test('a quick add that fails while the next one is typed loses neither sentence', async ({ page }) => {
  await signIn(page);
  const { open, passed } = gate();
  await onQuickAdd(page, async (r) => (await passed, r.fulfill({ status: 500, json: { error: 'Something went wrong.' } })));
  await quickAdd(page, `${TITLE} first tomorrow 3pm`);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openAddSheet(page);
  const field = page.getByLabel('Quick add');
  await field.fill(`${TITLE} second tomorrow 5pm`);
  open();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText(`Couldn’t add “${TITLE} first tomorrow 3pm”: Something went wrong.`);
  await expect(field).toHaveValue(`${TITLE} second tomorrow 5pm`);
  await proofShot(page, 'quick-add-both-kept');

  await dialog.getByRole('button', { name: 'Bring it back' }).click();
  await expect(field).toHaveValue(`${TITLE} first tomorrow 3pm`);
  await expect(dialog).toContainText(`Not added yet: “${TITLE} second tomorrow 5pm”`);
  await field.press('Enter');
  await expect(field).toHaveValue(`${TITLE} second tomorrow 5pm`);
  await field.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await events()).sort()).toEqual([`${TITLE} first`, `${TITLE} second`]);
});

test('a slow quick add never pulls you off the page you moved to', async ({ page }) => {
  let asked = 0;
  page.on('dialog', (d) => (asked++, d.accept()));
  await signIn(page);
  const { open, passed } = gate();
  await onQuickAdd(page, async (r) => (await passed, r.continue()));
  await quickAdd(page, `${TITLE} slow in 3 months 3pm`);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openAddSheet(page);
  await page.getByRole('link', { name: 'Event', exact: true }).click();
  await page.getByLabel('Title').fill('Half typed');
  open();
  await expect(mainToast(page)).toContainText(`Added ${TITLE}`);
  await expect(page).toHaveURL(/\/events\/new/);
  await expect(page.getByLabel('Title')).toHaveValue('Half typed');
  expect(asked).toBe(0);
});

test('sending a quick add again after a timeout whose add went through adds it once', async ({ page }) => {
  await signIn(page);
  const ids: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/quick-add')) ids.push((r.postDataJSON() as { requestId: string }).requestId);
  });
  await onQuickAdd(page, async (r) => (await r.fetch(), r.fulfill({ status: 504, body: 'gateway timeout' })));
  await quickAdd(page, `${TITLE} gate tomorrow 3pm`);
  const field = page.getByLabel('Quick add');
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('504');
  await expect(field).toHaveValue(`${TITLE} gate tomorrow 3pm`);
  await field.press('Enter');
  await expect(mainToast(page)).toContainText(`Added ${TITLE}`);
  expect(await events('gate')).toEqual([`${TITLE} gate`]);

  await onQuickAdd(page, async (r) => r.fulfill({ status: 500, json: { error: 'Something went wrong.' } }));
  await quickAdd(page, `${TITLE} gate tomorrow 3pm`);
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await field.fill(`${TITLE} gate tomorrow 4pm`);
  await field.press('Enter');
  await expect.poll(() => events('gate')).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
  expect(new Set(ids).size).toBe(3);
});

test('Undo on a waiting quick add takes it back when only its answer was lost', async ({ page, context }) => {
  await signIn(page);
  await onQuickAdd(page, async (r) => (await r.fetch(), await context.setOffline(true), r.abort('failed')));
  await quickAdd(page, `${TITLE} lost tomorrow 5pm`);
  await expect(mainToast(page)).toContainText('Waiting to add');
  expect(await events('lost')).toEqual([`${TITLE} lost`]);
  await mainToast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.offline-tag.float')).toHaveText('Offline');
  await context.setOffline(false);
  await expect.poll(() => events('lost')).toEqual([]);
});

test('Undo on a waiting quick add takes it back while it is being sent', async ({ page, context }) => {
  await controlTime(page);
  await signIn(page);
  await context.setOffline(true);
  await quickAdd(page, `${TITLE} midway tomorrow 6pm`);
  await expect(mainToast(page)).toContainText('Waiting to add');
  const { open, passed } = gate();
  await onQuickAdd(page, async (r) => (await passed, r.continue()));
  const sent = page.waitForRequest('**/api/quick-add');
  await context.setOffline(false);
  await sent;
  await mainToast(page).getByRole('button', { name: 'Undo' }).click();
  const answered = page.waitForResponse('**/api/quick-add');
  open();
  await answered;
  await expect.poll(() => events('midway')).toEqual([]);
  await outboxSent(page);
  await letTimePass(page, 1000);
  await page.waitForTimeout(1000);
  await expect(mainToast(page)).toHaveCount(0);
  await expect(item(page, `${TITLE} midway`)).toHaveCount(0);
  expect(await events('midway')).toEqual([]);
});

test('scratch pad: a save that fails after it closed says so and keeps the text', async ({ page }) => {
  await signIn(page);
  const pad = page.getByRole('textbox', { name: 'Scratch pad' });
  const dialog = page.getByRole('dialog');
  await page.route('**/rest/v1/scratch_tabs*', (r) => (r.request().method() !== 'GET' ? r.fulfill({ status: 500, json: { message: 'boom' } }) : r.fallback()));
  await openPad(page);
  await pad.fill(`${NOTE} phone number`);
  await pad.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(mainToast(page)).toContainText('Your note couldn’t be saved');
  await page.unroute('**/rest/v1/scratch_tabs*');
  await openPad(page);
  await expect(pad).toHaveValue(`${NOTE} phone number`);
  await expect(dialog.getByRole('status')).toContainText('Not saved');
  await pad.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(firstNote).toBe(`${NOTE} phone number`);
  await expect(mainToast(page)).toHaveCount(0);
});

test('scratch pad: going Back right after typing keeps the text', async ({ page }) => {
  test.skip(!phone(page), 'the laptop’s pad stays on every page');
  await signIn(page);
  await page.getByRole('link', { name: 'Classes' }).filter({ visible: true }).click();
  await page.getByRole('link', { name: 'Calendar' }).filter({ visible: true }).click();
  await openPad(page);
  await page.getByRole('textbox', { name: 'Scratch pad' }).fill(`${NOTE} back`);
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(/\/classes/);
  await expect.poll(firstNote).toBe(`${NOTE} back`);
});

test('a Due soon item opens again after it was closed, and stays closed after a reload', async ({ page }) => {
  await controlTime(page);
  const { error } = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'assignment', title: `${TITLE} due`, due_at: new Date(Date.now() + 86_400_000).toISOString() });
  expect(error).toBeNull();
  await signIn(page);
  const row = page.locator('.due-open').filter({ hasText: `${TITLE} due`, visible: true });
  const dialog = page.getByRole('dialog');
  await row.click();
  await expect(dialog).toContainText(`${TITLE} due`);
  const entries = await page.evaluate(() => history.length);
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => history.length)).toBe(entries);
  await row.click();
  await expect(dialog).toContainText(`${TITLE} due`);
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(item(page, `${TITLE} due`).or(row).first()).toBeVisible();
  await letTimePass(page, 500);
  await expect(dialog).toHaveCount(0);
});

test('N does nothing while a popup is open', async ({ page }) => {
  test.skip(phone(page), 'laptop shortcut');
  await signIn(page);
  await page.locator('.due-open').filter({ visible: true }).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('n');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('n');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByLabel('Quick add')).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('offline: the waiting count opens the list from the keyboard, and closing it goes back there', async ({ page, context }) => {
  await signIn(page);
  await expect(page.locator('.month')).toBeVisible();
  await context.setOffline(true);
  await expect(page.locator('.offline-tag').filter({ visible: true })).toHaveText('Offline');
  await quickAdd(page, `${TITLE} waiting tomorrow 3pm`);
  const count = page.getByRole('button', { name: 'Offline · 1 waiting' });
  await expect(page.getByRole('status').filter({ hasText: 'Offline, 1 waiting' })).toHaveCount(1);
  await expect(page.getByRole('status').getByRole('button')).toHaveCount(0);
  await count.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Waiting to add' });
  await expect(sheet.getByRole('listitem')).toContainText(`${TITLE} waiting tomorrow 3pm`);
  await proofShot(page, 'waiting-one');
  await sheet.getByRole('button', { name: /^Remove/ }).click();
  await expect(sheet.getByRole('button', { name: /^Undo/ })).toBeFocused();
  await expect(sheet).toContainText('Nothing is waiting now.');
  await proofShot(page, 'waiting-none');
  await sheet.getByRole('button', { name: /^Undo/ }).evaluate((undo: HTMLButtonElement) => (undo.click(), undo.click()));
  await expect(sheet.getByRole('button', { name: /^Edit/ })).toBeFocused();
  await expect(sheet.getByRole('listitem')).toHaveCount(1);
  await sheet.getByRole('button', { name: /^Remove/ }).click();
  await sheet.press('Escape');
  await expect(page.locator('.offline-tag').filter({ visible: true })).toHaveText('Offline');
  await expect(page.locator('main h1')).toBeFocused();
  await context.setOffline(false);
  await outboxSent(page);
  expect(await events()).toEqual([]);
});
