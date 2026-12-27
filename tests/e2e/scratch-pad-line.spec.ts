import { expect, test, type Page, type Route } from '@playwright/test';
import { atRest, clearPadTabs, DEV_USER_ID, NY, phone, proofShot, pullSheet, service, signIn } from './helpers';

const LINE = 'E2E line';
const LONG = 'ask whether the study group for the linear algebra midterm still meets on the second floor of the library';

const pad = (page: Page) => page.getByRole('dialog', { name: 'Scratch pad' });
const note = (page: Page) => pad(page).getByRole('textbox', { name: 'Scratch pad' });
const control = (page: Page) => pad(page).locator('button.line-add');
const result = (page: Page) => pad(page).locator('.pad-added');
const openPad = (page: Page) => page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true }).click();
const press = (page: Page) => (phone(page) ? control(page).tap() : control(page).click());
const made = async () => (await service.from('events').select('title, starts_at').eq('user_id', DEV_USER_ID).like('title', `${LINE}%`)).data ?? [];
const unmake = () => service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${LINE}%`);
const itemCount = async () => {
  const counts = await Promise.all((['events', 'coursework'] as const).map((table) => service.from(table).select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID)));
  return counts.map((c) => c.count);
};

async function start(page: Page, ...bodies: string[]) {
  const { error } = await service.from('scratch_tabs').insert(bodies.map((body, i) => ({
    id: crypto.randomUUID(), user_id: DEV_USER_ID, name: `Note ${i + 1}`, color: null, body, created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  })));
  expect(error).toBeNull();
  await signIn(page);
  await openPad(page);
  await expect(note(page)).toBeFocused();
  await atRest(page);
}

const caretAfter = (page: Page, text: string) => note(page).evaluate((el: HTMLTextAreaElement, text) => {
  el.focus({ preventScroll: true });
  const at = el.value.indexOf(text) + text.length;
  el.setSelectionRange(at, at);
}, text);

async function closePad(page: Page) {
  if (phone(page)) await pullSheet(page);
  else await page.keyboard.press('Escape');
  await expect(pad(page)).toHaveCount(0);
}

async function holdSends(page: Page) {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const sent: string[] = [];
  await page.route('**/api/quick-add', async (route: Route) => {
    sent.push(route.request().postDataJSON().text);
    await held;
    await route.continue();
  });
  return { sent, release };
}

const offLevel = async (page: Page) => {
  const center = await note(page).evaluate((el: HTMLTextAreaElement) => {
    const upToCaret = el.cloneNode() as HTMLTextAreaElement;
    upToCaret.value = el.value.slice(0, el.selectionEnd);
    upToCaret.style.cssText += `;position:absolute;visibility:hidden;width:${el.offsetWidth}px;height:0;min-height:0;animation:none`;
    el.after(upToCaret);
    const bottom = upToCaret.scrollHeight - parseFloat(getComputedStyle(el).paddingBottom);
    upToCaret.remove();
    return el.getBoundingClientRect().top + bottom - parseFloat(getComputedStyle(el).lineHeight) / 2 - el.scrollTop;
  });
  const box = (await control(page).boundingBox())!;
  return Math.abs(box.y + box.height / 2 - center);
};

test.beforeEach(async () => {
  await clearPadTabs();
  await unmake();
});
test.afterEach(async () => {
  await clearPadTabs();
  await unmake();
});

test('a bulleted line lands on the calendar, the note stays as typed, and Undo takes it back', async ({ page }) => {
  const body = `errands\n- ${LINE} dentist thu 3pm\n\nbuy graph paper`;
  await start(page, body);
  await caretAfter(page, 'thu 3pm');
  await expect(control(page)).toHaveAccessibleName('Add this line to the calendar');
  await proofShot(page, 'line-ready');

  const { sent, release } = await holdSends(page);
  await press(page);
  await expect(control(page)).toHaveAttribute('aria-busy', 'true');
  await expect(note(page)).toBeFocused();
  if (phone(page)) await expect(page.locator('.phone-keys')).toBeVisible();
  await control(page).click({ force: true });
  await caretAfter(page, 'graph paper');
  await expect(control(page)).toHaveAttribute('aria-disabled', 'true');
  await control(page).click({ force: true });
  await caretAfter(page, 'thu 3pm');
  await proofShot(page, 'line-sending');
  release();

  await expect(result(page)).toContainText(/^Added E2E line dentist Thu 3.4pm/i);
  expect(sent).toEqual([`${LINE} dentist thu 3pm`]);
  const rows = await made();
  expect(rows.map((r) => r.title.toLowerCase())).toEqual([`${LINE} dentist`.toLowerCase()]);
  expect(new Date(rows[0].starts_at).toLocaleString('en-US', { timeZone: NY, weekday: 'short', hour: 'numeric', minute: '2-digit' })).toBe('Thu 3:00 PM');
  await expect(note(page)).toHaveValue(body);
  await expect(control(page)).toHaveAccessibleName('This line is on the calendar');
  await proofShot(page, 'line-added');
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  await proofShot(page, 'line-added-dark');
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));

  await result(page).getByRole('button', { name: 'Undo' }).click();
  await expect(result(page)).toHaveText('Undone.');
  await expect(note(page)).toBeFocused();
  await expect(control(page)).toHaveAccessibleName('Add this line to the calendar');
  expect(await made()).toEqual([]);
});

test('an empty line or a lone bullet has no control', async ({ page }) => {
  await start(page, 'errands\n\n- \nlast');
  await caretAfter(page, 'errands');
  await expect(control(page)).toBeVisible();
  await caretAfter(page, 'errands\n');
  await expect(control(page)).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(pad(page).locator(':focus')).toHaveCount(1);
  await caretAfter(page, '- ');
  await expect(control(page)).toBeHidden();
  await caretAfter(page, 'last');
  await expect(control(page)).toBeVisible();
});

test('a refused line shows the server message and writes nothing', async ({ page }) => {
  await start(page, '?!');
  const before = await itemCount();
  const answered = page.waitForResponse('**/api/quick-add');
  await press(page);
  const { error } = await (await answered).json();
  await expect(result(page)).toHaveText(error);
  await expect(note(page)).toHaveValue('?!');
  await expect(control(page)).toHaveAttribute('aria-disabled', 'false');
  expect(await itemCount()).toEqual(before);
  await proofShot(page, 'line-failed');
});

test('a connection dropped after the server saved it, then a retry, adds exactly one', async ({ page }) => {
  await start(page, `${LINE} lab thu 4pm`);
  const ids: string[] = [];
  await page.route('**/api/quick-add', async (route) => {
    ids.push(route.request().postDataJSON().requestId);
    if (ids.length > 1) return route.continue();
    await route.fetch();
    await route.abort('failed');
  });
  await press(page);
  await expect(result(page)).toHaveText('Couldn’t reach Penciled. Tap again once you’re online.');
  expect(await made()).toHaveLength(1);
  await proofShot(page, 'line-dropped');

  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(control(page)).toHaveAttribute('aria-disabled', 'false');
  await press(page);
  await expect(result(page)).toContainText('Added');
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
  expect(await made()).toHaveLength(1);
});

test('offline, the control is disabled and sends nothing', async ({ page }) => {
  await start(page, `${LINE} gym thu 7am`);
  const { sent } = await holdSends(page);
  await page.context().setOffline(true);
  await expect(control(page)).toHaveAttribute('aria-disabled', 'true');
  await control(page).click({ force: true });
  await expect(control(page)).toHaveAttribute('aria-busy', 'false');
  expect(sent).toEqual([]);
  await page.context().setOffline(false);
});

test('the control stays level with the caret on a wrapped line and after scrolling', async ({ page }) => {
  await start(page, [`top`, LONG, ...Array.from({ length: 30 }, (_, i) => `idea ${i + 1}`)].join('\n'));
  await note(page).evaluate((el) => (el.scrollTop = 0));
  for (const at of ['ask', 'the library']) {
    await caretAfter(page, at);
    await expect.poll(() => offLevel(page)).toBeLessThanOrEqual(1);
  }
  await note(page).evaluate((el) => (el.scrollTop = 40));
  await expect.poll(() => offLevel(page)).toBeLessThanOrEqual(1);
  await note(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
  await caretAfter(page, 'idea 30');
  await expect.poll(() => offLevel(page)).toBeLessThanOrEqual(1);
});

test('a send that finishes on another note or a closed pad marks only the line it came from', async ({ page }) => {
  const line = `${LINE} review thu 2pm`;
  await start(page, line, line);
  const { release } = await holdSends(page);
  await pad(page).getByRole('tab', { name: 'Note 1' }).click();
  await caretAfter(page, line);
  await press(page);
  await pad(page).getByRole('tab', { name: 'Note 2' }).click();
  await expect(control(page)).toHaveAccessibleName('Add this line to the calendar');
  await expect(pad(page).locator('.line-wash')).toHaveCount(0);
  await closePad(page);
  const answered = page.waitForResponse('**/api/quick-add');
  release();
  await answered;
  await openPad(page);
  await expect(result(page)).toContainText('Added E2E line review');
  await expect(result(page).getByRole('button', { name: 'Undo' })).toBeVisible();
  await expect(control(page)).toHaveAccessibleName('Add this line to the calendar');
  await pad(page).getByRole('tab', { name: 'Note 1' }).click();
  await caretAfter(page, line);
  await expect(control(page)).toHaveAccessibleName('This line is on the calendar');
  await expect.poll(made).toHaveLength(1);
});

test('only the newest footer message shows, and a long one leaves the save state clear', async ({ page }) => {
  const line = `${LINE} ${'supercalifragilisticexpialidocious '.repeat(3)}thu 5pm`;
  await start(page, line, 'spare', 'other');
  await page.route('**/api/quick-add', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), skipped: ['Left out E2E line holiday: no class that day'] } });
  });
  const removeNote = async (name: string) => {
    await pad(page).getByRole('tab', { name }).click();
    await pad(page).getByRole('button', { name: 'Edit tab' }).click();
    await pad(page).getByRole('button', { name: 'Delete tab' }).click();
  };
  const removed = pad(page).locator('.pad-removed');
  await removeNote('Note 3');
  await expect(removed).toContainText('Deleted Note 3.');
  await pad(page).getByRole('tab', { name: 'Note 1' }).click();
  await press(page);
  await expect(removed).toBeEmpty();
  await expect(result(page)).toContainText('Left out E2E line holiday');
  await expect(pad(page).locator('.save-state')).toHaveText('Saved');
  const footer = (await pad(page).locator('.pad-foot').boundingBox())!;
  const added = (await result(page).boundingBox())!;
  const saved = (await pad(page).locator('.save-state').boundingBox())!;
  expect(added.x + added.width <= saved.x || added.y + added.height <= saved.y).toBe(true);
  expect(saved.x + saved.width).toBeLessThanOrEqual(footer.x + footer.width + 0.5);
  expect(added.x).toBeGreaterThanOrEqual(footer.x - 0.5);
  await proofShot(page, 'line-long');

  await removeNote('Note 2');
  await expect(removed).toContainText('Deleted Note 2.');
  await expect(result(page)).toBeEmpty();
});

test('a line added before the pad was closed or the page left is still marked', async ({ page }) => {
  await start(page, `${LINE} study thu 1pm`);
  await press(page);
  await expect(result(page)).toContainText('Added');
  await closePad(page);
  await openPad(page);
  await expect(control(page)).toHaveAccessibleName('This line is on the calendar');
  await expect(result(page)).toBeEmpty();
  await closePad(page);
  await page.getByRole('link', { name: 'Classes' }).filter({ visible: true }).click();
  await page.getByRole('link', { name: 'Calendar' }).filter({ visible: true }).click();
  await openPad(page);
  await expect(control(page)).toHaveAccessibleName('This line is on the calendar');
  expect(await made()).toHaveLength(1);
});

test('a refusal that arrives after the pad is closed is told in a notification', async ({ page }) => {
  await start(page, `${LINE} nonsense`);
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/quick-add', async (route) => {
    await held;
    await route.fulfill({ status: 422, json: { error: 'No day in that one.' } });
  });
  await press(page);
  await expect(control(page)).toHaveAttribute('aria-busy', 'true');
  await closePad(page);
  release();
  const toast = page.locator('.toast', { hasText: 'No day in that one.' });
  await expect(toast).toContainText(`${LINE} nonsense`);
  await expect(toast).toHaveCount(1);
  if (process.env.PROOF_DIR) await page.screenshot({ path: `${process.env.PROOF_DIR}/line-missed-${phone(page) ? 'phone' : 'laptop'}.png` });
  await toast.getByRole('button', { name: 'Open' }).click();
  await expect(result(page)).toHaveText('No day in that one.');
  await expect(toast).toHaveCount(0);
});

test('deleting a note while a line is sending keeps the Undo for the note', async ({ page }) => {
  await start(page, `${LINE} call thu 6pm`, 'spare');
  const { release } = await holdSends(page);
  await pad(page).getByRole('tab', { name: 'Note 1' }).click();
  await press(page);
  await pad(page).getByRole('tab', { name: 'Note 2' }).click();
  await pad(page).getByRole('button', { name: 'Edit tab' }).click();
  await pad(page).getByRole('button', { name: 'Delete tab' }).click();
  release();
  await expect(result(page)).toContainText('Added');
  await expect(pad(page).locator('.pad-removed').getByRole('button', { name: 'Undo' })).toBeVisible();
});

test('identical lines are added one by one, and the wash goes to the one that was sent', async ({ page }) => {
  const line = `${LINE} shift thu 8am`;
  await start(page, `${line}\nbreak\n${line}`);
  const rowTop = async (locator: ReturnType<typeof control>) => (await locator.boundingBox())!.y - (await note(page).boundingBox())!.y;
  await caretAfter(page, line);
  await press(page);
  await expect(control(page)).toHaveAccessibleName('This line is on the calendar');
  await caretAfter(page, `break\n${line}`);
  await expect(control(page)).toHaveAccessibleName('Add this line to the calendar');
  const { release } = await holdSends(page);
  await press(page);
  await expect.poll(() => rowTop(pad(page).locator('.line-wash'))).toBeGreaterThan(50);
  release();
  await expect(control(page)).toHaveAccessibleName('This line is on the calendar');
  expect(await made()).toHaveLength(2);
  await caretAfter(page, 'break');
  await expect.poll(() => rowTop(pad(page).locator('.line-stamp'))).toBeGreaterThan(40);
});

test('after Undo by keyboard the focus is back in the note, with the caret where it was', async ({ page }) => {
  await start(page, `${LINE} walk thu 9am\nlater`);
  await caretAfter(page, '9am');
  await press(page);
  const undo = result(page).getByRole('button', { name: 'Undo' });
  await undo.focus();
  await page.keyboard.press('Enter');
  await expect(result(page)).toHaveText('Undone.');
  await expect(note(page)).toBeFocused();
  expect(await note(page).evaluate((el: HTMLTextAreaElement) => el.selectionEnd)).toBe(`${LINE} walk thu 9am`.length);
});

test('nothing is sent while an Undo is running', async ({ page }) => {
  await start(page, `${LINE} first thu 9am\n${LINE} second thu 10am`);
  await caretAfter(page, '9am');
  await press(page);
  await expect(result(page)).toContainText('Added');
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/rest/v1/quick_add_batches*', async (route) => {
    await held;
    await route.continue();
  });
  await result(page).getByRole('button', { name: 'Undo' }).click();
  await caretAfter(page, '10am');
  await expect(control(page)).toHaveAttribute('aria-disabled', 'true');
  release();
  await expect(result(page)).toHaveText('Undone.');
  await expect(control(page)).toHaveAttribute('aria-disabled', 'false');
});

test('an Undo that leaves the event on the calendar leaves the line marked', async ({ page }) => {
  await start(page, `${LINE} recital thu 11am`);
  await press(page);
  await expect(result(page)).toContainText('Added');
  await service.from('events').update({ is_edited: true }).eq('user_id', DEV_USER_ID).like('title', `${LINE}%`);
  await result(page).getByRole('button', { name: 'Undo' }).click();
  await expect(result(page)).toHaveText('It was changed since, so it stays on the calendar.');
  await expect(control(page)).toHaveAccessibleName('This line is on the calendar');
  expect(await made()).toHaveLength(1);
});

test('an Undo already done elsewhere frees the line once the event is gone', async ({ page }) => {
  await start(page, `${LINE} office hours thu 12pm`);
  const answered = page.waitForResponse('**/api/quick-add');
  await press(page);
  const { undoId } = await (await answered).json();
  await unmake();
  await service.from('quick_add_batches').update({ undone_at: new Date().toISOString() }).eq('id', undoId);
  await result(page).getByRole('button', { name: 'Undo' }).click();
  await expect(result(page)).toHaveText('That was already undone.');
  await expect(control(page)).toHaveAccessibleName('Add this line to the calendar');
});
