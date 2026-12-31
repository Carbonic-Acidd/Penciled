import { expect, test, type Page, type Route } from '@playwright/test';
import { atRest, clearPadTabs, DEV_USER_ID, NY, phone, proofShot, pullSheet, service, signIn } from './helpers';

const LINE = 'E2E line';

const pad = (page: Page) => page.getByRole('dialog', { name: 'Scratch pad' });
const note = (page: Page) => pad(page).getByRole('textbox', { name: 'Scratch pad' });
const plus = (page: Page) => pad(page).getByRole('button', { name: 'Add the highlighted text to the calendar' });
const toast = (page: Page) => page.locator('.toast');
const openPad = (page: Page) => page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true }).click();
const press = (page: Page) => (phone(page) ? plus(page).tap() : plus(page).click());
const made = async () => (await service.from('events').select('title, starts_at').eq('user_id', DEV_USER_ID).like('title', `${LINE}%`).order('starts_at')).data ?? [];
const nyTime = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: NY, weekday: 'short', hour: 'numeric', minute: '2-digit' });

async function clean() {
  await clearPadTabs();
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${LINE}%`);
}

async function start(page: Page, body: string) {
  await service.from('scratch_tabs').insert({ id: crypto.randomUUID(), user_id: DEV_USER_ID, name: 'Note 1', body }).throwOnError();
  await signIn(page);
  await openPad(page);
  await expect(note(page)).toBeFocused();
  await atRest(page);
}

const highlight = (page: Page, text: string) => note(page).evaluate((el: HTMLTextAreaElement, text) => {
  const at = el.value.indexOf(text);
  el.setSelectionRange(at, at + text.length);
}, text);

const highlighted = (page: Page) => note(page).evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd));

async function holdSends(page: Page, answer: (route: Route) => Promise<void> = (route) => route.continue()) {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const sent: string[] = [];
  await page.route('**/api/quick-add', async (route) => {
    sent.push(route.request().postDataJSON().text);
    await held;
    await answer(route);
  });
  return { sent, release };
}

const recordStrokes = (page: Page) => page.evaluate(() => {
  const seen: { behindPad: boolean; x: number; y: number }[] = [];
  Object.assign(window, { seen });
  new MutationObserver((changes) => {
    for (const node of changes.flatMap((c) => [...c.addedNodes])) {
      if (!(node instanceof SVGElement) || !node.matches('.fly-stroke')) continue;
      const { x, y } = node.querySelector<SVGPathElement>('.lead')!.getPointAtLength(0);
      seen.push({ behindPad: node.parentElement!.matches('.modal-backdrop') && getComputedStyle(node).zIndex === '-1', x, y });
    }
  }).observe(document.body, { childList: true, subtree: true });
});
const strokes = (page: Page) => page.evaluate(() => (window as unknown as { seen: { behindPad: boolean; x: number; y: number }[] }).seen);

test.beforeEach(clean);
test.afterEach(clean);

test('scratch pad: highlighted text goes to the calendar from the + by Undo, and the notification takes it back', async ({ page }) => {
  const day = new Date(Date.now() + 2 * 86_400_000).toLocaleString('en-US', { timeZone: NY, weekday: 'short' });
  const line = `${LINE} dentist ${day.toLowerCase()} 3pm`;
  const body = `errands\n- ${line}\n\nbuy graph paper`;
  await start(page, body);
  await expect(plus(page)).toHaveAttribute('aria-disabled', 'true');
  await proofShot(page, 'add-gray');
  const gray = await plus(page).locator('span').evaluate((el) => getComputedStyle(el).backgroundColor);

  await highlight(page, `- ${line}`);
  await expect(plus(page)).toHaveAttribute('aria-disabled', 'false');
  await atRest(page);
  expect(await plus(page).locator('span').evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(gray);
  await proofShot(page, 'add-highlighted');

  const { sent, release } = await holdSends(page);
  await recordStrokes(page);
  await press(page);
  await expect(plus(page)).toHaveAttribute('aria-busy', 'true');
  await expect(plus(page).locator('.squig')).toBeVisible();
  await expect(note(page)).toBeFocused();
  await plus(page).click({ force: true });
  await proofShot(page, 'add-sending');
  release();

  await expect(toast(page)).toContainText(new RegExp(`Added ${LINE} dentist ${day} 3.4pm`, 'i'));
  expect(sent).toEqual([line]);
  const button = (await plus(page).boundingBox())!;
  const flown = await strokes(page);
  expect(flown.map((s) => s.behindPad).sort()).toEqual([false, true]);
  for (const from of flown) {
    expect(Math.abs(from.x - button.x - button.width / 2)).toBeLessThan(2);
    expect(Math.abs(from.y - button.y - button.height / 2)).toBeLessThan(2);
  }

  await expect(plus(page)).toHaveAttribute('aria-busy', 'false');
  await expect(plus(page)).toHaveAttribute('aria-disabled', 'true');
  expect(await highlighted(page)).toBe('');
  await expect(note(page)).toHaveValue(body);
  const rows = await made();
  expect(rows.map((r) => [r.title.toLowerCase(), nyTime(r.starts_at)])).toEqual([[`${LINE} dentist`.toLowerCase(), `${day} 3:00 PM`]]);

  await toast(page).getByRole('button', { name: 'Undo' }).hover();
  await atRest(page);
  const said = (await toast(page).boundingBox())!;
  const sheet = (await pad(page).boundingBox())!;
  expect(said.y).toBeGreaterThanOrEqual(sheet.y + sheet.height);
  if (phone(page)) {
    const keys = (await page.locator('.phone-keys').boundingBox())!;
    expect(said.y + said.height).toBeLessThanOrEqual(keys.y);
  } else expect(said.y + said.height).toBeGreaterThan(page.viewportSize()!.height - 40);
  await proofShot(page, 'add-added');
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  await proofShot(page, 'add-added-dark');
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));

  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(toast(page)).toHaveCount(0);
  await expect(note(page)).toBeFocused();
  await expect.poll(made).toEqual([]);
});

test('scratch pad: several highlighted lines are added together', async ({ page }) => {
  await start(page, `- ${LINE} lab thu 4pm\n- ${LINE} gym fri 7am`);
  await note(page).press('ControlOrMeta+a');
  await press(page);
  await expect(toast(page)).toBeVisible();
  expect((await made()).map((r) => nyTime(r.starts_at)).sort()).toEqual(['Fri 7:00 AM', 'Thu 4:00 PM']);
});

test('scratch pad: a refused add says why under the pad and keeps the highlight', async ({ page }) => {
  await start(page, '?!');
  await highlight(page, '?!');
  const answered = page.waitForResponse('**/api/quick-add');
  await press(page);
  const { error } = await (await answered).json();
  await expect(toast(page)).toHaveText(`Couldn’t add “?!”: ${error}`);
  await expect(toast(page)).toBeVisible();
  await expect(plus(page)).toHaveAttribute('aria-disabled', 'false');
  expect(await highlighted(page)).toBe('?!');
  await toast(page).hover();
  await proofShot(page, 'add-refused');
});

test('scratch pad: an add that loses the connection after saving waits, and goes in once', async ({ page }) => {
  await start(page, `${LINE} review thu 2pm`);
  await highlight(page, `${LINE} review thu 2pm`);
  let tries = 0;
  await page.route('**/api/quick-add', async (route) => {
    tries += 1;
    if (tries > 1) return route.continue();
    await route.fetch();
    await route.abort('failed');
  });
  await press(page);
  await expect(toast(page)).toContainText('Waiting to add');
  await expect(toast(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(toast(page)).toContainText('Added');
  await expect(toast(page)).toBeVisible();
  expect(await made()).toHaveLength(1);
});

test('scratch pad: a second add started while the first streak flies stays busy until its own answer', async ({ page }) => {
  await start(page, `${LINE} one thu 9am\n${LINE} two thu 10am`);
  await highlight(page, `${LINE} one thu 9am`);
  await press(page);
  await expect(page.locator('.fly-stroke').first()).toBeAttached();
  const { sent, release } = await holdSends(page);
  await highlight(page, `${LINE} two thu 10am`);
  await plus(page).click();
  await expect(plus(page)).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.fly-stroke')).toHaveCount(0);
  await expect(toast(page)).toContainText('one');
  await expect(plus(page)).toHaveAttribute('aria-busy', 'true');
  await plus(page).click();
  release();
  await expect(toast(page)).toContainText('two');
  expect(sent).toHaveLength(1);
  expect(await made()).toHaveLength(2);
});

test('scratch pad: an add still going when the pad closes finishes on the calendar', async ({ page }) => {
  await start(page, `${LINE} study thu 1pm`);
  await highlight(page, `${LINE} study thu 1pm`);
  const { release } = await holdSends(page);
  await press(page);
  await expect(plus(page)).toHaveAttribute('aria-busy', 'true');
  if (phone(page)) await pullSheet(page);
  else await page.keyboard.press('Escape');
  await expect(pad(page)).toHaveCount(0);
  release();
  await expect(toast(page)).toContainText('Added');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(made).toEqual([]);
});

test('scratch pad: the whole add and its Undo work from the keyboard', async ({ page }) => {
  await start(page, `${LINE} walk thu 9am`);
  await note(page).press('ControlOrMeta+a');
  await page.keyboard.press('Tab');
  await expect(plus(page)).toBeFocused();
  await expect(plus(page)).toHaveAttribute('aria-disabled', 'false');
  await page.keyboard.press('Enter');
  await expect(toast(page)).toContainText('Added');
  await note(page).focus();
  await page.keyboard.press('Tab');
  await expect(toast(page).locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(toast(page).getByRole('button', { name: 'Undo' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(plus(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(toast(page).getByRole('button', { name: 'Undo' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(note(page)).toBeFocused();
  await toast(page).getByRole('button', { name: 'Undo' }).focus();
  await page.keyboard.press('Enter');
  await expect(note(page)).toBeFocused();
  await expect.poll(made).toEqual([]);
});

test('scratch pad: opening the new item from its notification closes the pad', async ({ page }) => {
  await start(page, `${LINE} call thu 6pm`);
  await highlight(page, `${LINE} call thu 6pm`);
  await press(page);
  await toast(page).getByRole('button', { name: /^Added/ }).click();
  await expect(pad(page)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toContainText(`${LINE} call`, { ignoreCase: true });
});

test('scratch pad: with reduced motion the add flies no stroke', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, `${LINE} recital thu 11am`);
  await highlight(page, `${LINE} recital thu 11am`);
  await recordStrokes(page);
  await press(page);
  await expect(toast(page)).toContainText('Added');
  expect(await strokes(page)).toEqual([]);
});
