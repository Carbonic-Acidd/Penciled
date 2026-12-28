import { expect, test, type Page } from '@playwright/test';
import { atRest, clearPadTabs, DEV_USER_ID, firstNote, phone, proofShot, service, signIn, swipeAcross } from './helpers';

const pad = (page: Page) => page.getByRole('dialog', { name: 'Scratch pad' });
const note = (page: Page) => pad(page).getByRole('textbox', { name: 'Scratch pad' });
const boxes = (page: Page) => pad(page).getByRole('checkbox');
const box = (page: Page, name: string) => pad(page).getByRole('checkbox', { name, exact: true });
const button = (page: Page, name: string) => pad(page).getByRole('button', { name, exact: true });
const openPad = (page: Page) => page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true }).click();

const open = '☐\u2002';
const done = '☒\u2002';
const dot = '•\u2002';
const styled = (page: Page, name: 'bold' | 'italic' | 'underline' | 'strike' | 'highlight') => pad(page).locator(`.is-${name}`);
const openBar = (page: Page) => button(page, 'Formatting').click();
const picked = (page: Page) => note(page).evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd));
const long = 'Something green for the potluck on Friday that travels well on the bus and does not need a fridge or a second trip back to the dorm';

async function seed(...notes: { name: string; body: string }[]) {
  const { error } = await service.from('scratch_tabs').insert(notes.map((n, i) => ({
    ...n, id: crypto.randomUUID(), user_id: DEV_USER_ID, color: '#f09a92', created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  })));
  expect(error).toBeNull();
}

async function start(page: Page, ...notes: { name: string; body: string }[]) {
  await seed(...notes);
  await signIn(page);
  await openPad(page);
  await expect(note(page)).toHaveValue(notes[0].body);
  await atRest(page);
}

async function tapBox(page: Page, name: string) {
  await atRest(page);
  const at = (await box(page, name).boundingBox())!;
  const x = at.x + at.width / 2;
  const y = at.y + at.height / 2;
  if (phone(page)) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

const select = (page: Page, from: string, to = from) => note(page).evaluate((el: HTMLTextAreaElement, [a, b]) => {
  el.focus();
  el.setSelectionRange(el.value.indexOf(a), el.value.indexOf(b) + b.length);
}, [from, to]);

const caretAtEndOf = (page: Page, words: string) => note(page).evaluate((el: HTMLTextAreaElement, w) => {
  el.focus();
  const at = el.value.indexOf(w) + w.length;
  el.setSelectionRange(at, at);
}, words);

const misaligned = (page: Page) => pad(page).evaluate((dialog) => {
  const area = dialog.querySelector('textarea')!;
  const style = getComputedStyle(area);
  const twin = document.createElement('div');
  for (const p of ['font', 'fontVariantNumeric', 'fontKerning', 'fontVariantLigatures', 'letterSpacing', 'lineHeight', 'padding', 'whiteSpace', 'overflowWrap', 'tabSize'] as const) twin.style[p] = style[p];
  const bounds = area.getBoundingClientRect();
  Object.assign(twin.style, { position: 'fixed', boxSizing: 'border-box', left: `${bounds.left}px`, top: `${bounds.top - area.scrollTop}px`, width: `${area.clientWidth}px` });
  twin.textContent = area.value;
  document.body.append(twin);
  const height = twin.scrollHeight;
  const range = document.createRange();
  const starts = [...area.value.matchAll(/^[☐☒]\u2002/gm)].map((m) => m.index);
  const off = [...dialog.querySelectorAll('[role="checkbox"]')].map((b, i) => {
    range.setStart(twin.firstChild!, starts[i]);
    range.setEnd(twin.firstChild!, starts[i] + 2);
    const word = range.getBoundingClientRect();
    const hit = b.getBoundingClientRect();
    return Math.max(Math.abs(hit.top + hit.height / 2 - (word.top + word.height / 2)), Math.abs(hit.right - word.right));
  });
  const lineStarts = [0, ...[...area.value.matchAll(/\n/g)].map((m) => m.index + 1)];
  const words = [...dialog.querySelectorAll('.note-line')].map((line, i) => {
    const drawn = [...line.lastElementChild!.getClientRects()].at(-1);
    const end = (lineStarts[i + 1] ?? area.value.length + 1) - 1;
    if (!drawn || end <= lineStarts[i] || end > area.value.length) return 0;
    range.setStart(twin.firstChild!, end - 1);
    range.setEnd(twin.firstChild!, end);
    const last = [...range.getClientRects()].at(-1)!;
    return Math.max(Math.abs(drawn.right - last.right), Math.abs(drawn.top + drawn.height / 2 - last.top - last.height / 2));
  });
  const clone = area.cloneNode() as HTMLTextAreaElement;
  clone.value = area.value;
  Object.assign(clone.style, { position: 'absolute', visibility: 'hidden', height: '0', minHeight: '0', width: `${area.offsetWidth}px` });
  area.after(clone);
  const wrapsLikeTheNote = clone.scrollHeight === height;
  clone.remove();
  twin.remove();
  return { wordsUnderTheCaret: Math.max(...words) <= 1, wordsOff: Math.max(...words), boxes: off.length, onTheirLines: off.every((d) => d <= 1), worst: Math.max(...off), wrapsLikeTheNote };
});

test.beforeEach(clearPadTabs);
test.afterEach(clearPadTabs);

test('highlighted words take a style, and a style picked at the caret starts with the next letter', async ({ page }) => {
  await start(page, { name: 'Bio', body: 'Bio midterm\nReread ch 4 tonight' });
  await expect(button(page, 'Bold')).toHaveCount(0);
  await openBar(page);
  await expect(button(page, 'Formatting')).toHaveAttribute('aria-expanded', 'true');

  await select(page, 'Bio midterm');
  await atRest(page);
  const moving = await button(page, 'Bold').evaluate((bold: HTMLElement) => {
    bold.click();
    return document.querySelector('.note-page')!.getAnimations().length;
  });
  expect(moving).toBe(0);
  await expect(styled(page, 'bold')).toHaveText('Bio midterm');
  await expect(button(page, 'Bold')).toHaveAttribute('aria-pressed', 'true');
  expect(await picked(page)).toBe('Bio midterm');
  await expect(note(page)).toBeFocused();

  await select(page, 'ch 4');
  for (const name of ['Italic', 'Underline', 'Highlight']) await button(page, name).click();
  for (const name of ['italic', 'underline', 'highlight'] as const) await expect(styled(page, name)).toHaveText('ch 4');
  await expect(button(page, 'Bold')).toHaveAttribute('aria-pressed', 'false');

  await caretAtEndOf(page, 'tonight');
  await button(page, 'Strikethrough').click();
  await expect(button(page, 'Strikethrough')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.type(' or never');
  await button(page, 'Strikethrough').click();
  await page.keyboard.type(', ok');
  await expect(styled(page, 'strike')).toHaveText(' or never');
  await expect(note(page)).toHaveValue('Bio midterm\nReread ch 4 tonight or never, ok');
  await proofShot(page, 'format-styles');

  await expect.poll(firstNote).toBe('\u206aBio midterm\u206a\nReread \u206b\u206c\u206ech 4\u206b\u206c\u206e tonight\u206d or never\u206d, ok');
  await page.reload();
  await openPad(page);
  await expect(styled(page, 'bold')).toHaveText('Bio midterm');
  await expect(styled(page, 'strike')).toHaveText(' or never');
  await expect(note(page)).toHaveValue('Bio midterm\nReread ch 4 tonight or never, ok');
});

test('undo takes a style off and keeps the words highlighted', async ({ page }) => {
  await start(page, { name: 'Bio', body: 'Reread ch 4 tonight' });
  await openBar(page);
  await select(page, 'ch 4');
  await button(page, 'Bold').click();
  await button(page, 'Undo typing').click();
  await expect(styled(page, 'bold')).toHaveCount(0);
  expect(await picked(page)).toBe('ch 4');
  await button(page, 'Redo typing').click();
  await expect(styled(page, 'bold')).toHaveText('ch 4');
  await button(page, 'Bold').click();
  await expect.poll(firstNote).toBe('Reread ch 4 tonight');
});

test('a list starts on the next line, or takes over the highlighted ones', async ({ page }) => {
  await start(page, { name: 'Trip', body: 'Pack\n\nTent\nStove' });
  await openBar(page);
  await caretAtEndOf(page, 'Pack');
  await button(page, 'Numbered list').click();
  await page.keyboard.type('Socks');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Map');
  await expect(note(page)).toHaveValue('Pack\n1.\u2002Socks\n2.\u2002Map\n\nTent\nStove');
  await expect(button(page, 'Numbered list')).toHaveAttribute('aria-pressed', 'true');

  await select(page, 'Tent', 'Stove');
  await button(page, 'Bullets').click();
  await expect(note(page)).toHaveValue(`Pack\n1.\u2002Socks\n2.\u2002Map\n\n${dot}Tent\n${dot}Stove`);
  await proofShot(page, 'format-lists');
  await button(page, 'Checkboxes').click();
  await expect(boxes(page)).toHaveCount(2);
  await button(page, 'Checkboxes').click();
  await expect(note(page)).toHaveValue('Pack\n1.\u2002Socks\n2.\u2002Map\n\nTent\nStove');
});

test('keyboard shortcuts format without opening the bar', async ({ page }) => {
  test.skip(phone(page), 'laptop keyboard');
  await start(page, { name: 'Bio', body: 'Reread ch 4' });
  await select(page, 'ch 4');
  await note(page).press('ControlOrMeta+b');
  await note(page).press('ControlOrMeta+Shift+h');
  await expect(styled(page, 'bold')).toHaveText('ch 4');
  await expect(styled(page, 'highlight')).toHaveText('ch 4');
  await note(page).press('ControlOrMeta+Shift+Digit8');
  await expect(note(page)).toHaveValue(`${dot}Reread ch 4`);
});

test('a Japanese word is left alone until it is finished', async ({ page }) => {
  test.skip(phone(page), 'laptop keyboard');
  await start(page, { name: 'Bio', body: '1.\u2002one\n2.\u2002two\n3.\u2002three' });
  await select(page, 'one\n2.\u2002two');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'か', selectionStart: 0, selectionEnd: 0 });
  await cdp.send('Input.imeSetComposition', { text: 'かき', selectionStart: 0, selectionEnd: 0 });
  await expect(note(page)).toHaveValue('1.\u2002かき\n3.\u2002three');
  await cdp.send('Input.insertText', { text: '柿' });
  await expect(note(page)).toHaveValue('1.\u2002柿\n2.\u2002three');
  await cdp.detach();
});

test('the phone keyboard types in the picked style and stays up', async ({ page }) => {
  test.skip(!phone(page), 'phone keyboard');
  await start(page, { name: 'Bio', body: '' });
  const keys = page.getByRole('group', { name: 'Keyboard' });
  await openBar(page);
  await button(page, 'Bold').tap();
  await expect(keys).toBeVisible();
  for (const key of ['b', 'i', 'o']) await keys.getByRole('button', { name: key, exact: true }).tap();
  await expect(styled(page, 'bold')).toHaveText('Bio');
  await button(page, 'Bullets').tap();
  await keys.getByRole('button', { name: 'a', exact: true }).tap();
  await expect(note(page)).toHaveValue(`Bio\n${dot}A`);
  await expect(styled(page, 'bold')).toHaveText('Bio');
  const tools = await pad(page).getByRole('group', { name: 'Formatting' }).getByRole('button').evaluateAll((all) => all.map((b) => b.getBoundingClientRect().toJSON()));
  expect(tools).toHaveLength(8);
  for (const { width, height, right } of tools) {
    expect(width).toBeGreaterThanOrEqual(38);
    expect(height).toBeGreaterThanOrEqual(44);
    expect(right).toBeLessThanOrEqual(390);
  }
  await proofShot(page, 'format-keyboard');
});

test('selected lines become a list, ticked by pointer and by keyboard', async ({ page }) => {
  await start(page, { name: 'Groceries', body: 'Milk\nEggs\nBread\nNotes' });
  await expect(boxes(page)).toHaveCount(0);
  await openBar(page);
  await expect(button(page, 'Checkboxes')).toHaveAttribute('aria-pressed', 'false');

  await select(page, 'Milk', 'Bread');
  if (phone(page)) await button(page, 'Checkboxes').click();
  else {
    await button(page, 'Checkboxes').press('Enter');
    await expect(note(page)).toBeFocused();
    expect(await picked(page)).toBe(`Milk\n${open}Eggs\n${open}Bread`);
  }
  await expect(boxes(page)).toHaveCount(3);
  await expect(button(page, 'Checkboxes')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(firstNote).toBe(`${open}Milk\n${open}Eggs\n${open}Bread\nNotes`);
  await caretAtEndOf(page, 'Notes');
  await expect(button(page, 'Checkboxes')).toHaveAttribute('aria-pressed', 'false');
  await proofShot(page, 'checklist-list');

  await note(page).evaluate((el: HTMLTextAreaElement) => {
    el.blur();
    const move = el.setSelectionRange.bind(el);
    el.setSelectionRange = (...args) => {
      el.dataset.caretMoved = 'true';
      move(...args);
    };
  });
  await tapBox(page, 'Eggs');
  await expect(box(page, 'Eggs')).toBeChecked();
  await expect.poll(firstNote).toBe(`${open}Milk\n${done}Eggs\n${open}Bread\nNotes`);
  await expect(note(page)).not.toBeFocused();
  await expect(note(page)).not.toHaveAttribute('data-caret-moved');

  await caretAtEndOf(page, 'Notes');
  await tapBox(page, 'Milk');
  await expect(box(page, 'Milk')).toBeChecked();
  await expect(note(page)).toBeFocused();
  expect(await note(page).evaluate((el: HTMLTextAreaElement) => el.selectionStart === el.value.length)).toBe(true);

  await caretAtEndOf(page, 'Bread');
  await note(page).press('ControlOrMeta+Enter');
  await expect(box(page, 'Bread')).toBeChecked();
  await expect(note(page)).toHaveValue(`${done}Milk\n${done}Eggs\n${done}Bread\nNotes`);
  await note(page).press('ControlOrMeta+Enter');
  await expect(box(page, 'Bread')).not.toBeChecked();

  await box(page, 'Bread').focus();
  await page.keyboard.press('Space');
  await expect(box(page, 'Bread')).toBeChecked();
  await page.keyboard.press('Enter');
  await expect(box(page, 'Bread')).not.toBeChecked();
  await proofShot(page, 'checklist-ticked');
});

test('Enter carries the list on, Enter on an empty line ends it, Backspace makes a line plain', async ({ page }) => {
  await start(page, { name: 'To do', body: `${done}Bus` });
  await caretAtEndOf(page, 'Bus');
  await note(page).press('Enter');
  await note(page).pressSequentially('Gym');
  await expect(note(page)).toHaveValue(`${done}Bus\n${open}Gym`);
  await expect(box(page, 'Gym')).not.toBeChecked();
  await note(page).press('Enter');
  await expect(boxes(page)).toHaveCount(3);
  await note(page).press('Enter');
  await expect(note(page)).toHaveValue(`${done}Bus\n${open}Gym\n`);
  await expect(boxes(page)).toHaveCount(2);

  await caretAtEndOf(page, done);
  await note(page).press('Enter');
  await expect(note(page)).toHaveValue(`${open}\n${done}Bus\n${open}Gym\n`);
  await note(page).press('ControlOrMeta+z');
  await expect(note(page)).toHaveValue(`${done}Bus\n${open}Gym\n`);

  await caretAtEndOf(page, open);
  await note(page).press('Backspace');
  await expect(note(page)).toHaveValue(`${done}Bus\nGym\n`);
  await expect(boxes(page)).toHaveCount(1);
  await expect.poll(firstNote).toBe(`${done}Bus\nGym\n`);
});

test('pasting, deleting across items, Undo and Redo keep text and boxes together', async ({ page }) => {
  await start(page, { name: 'Trip', body: 'Tent\nStove' }, { name: 'Other', body: 'Just a note' });
  const undo = button(page, 'Undo typing');
  const redo = button(page, 'Redo typing');
  const both = async (before: string, after: string) => {
    await undo.click();
    await expect(note(page)).toHaveValue(before);
    await redo.click();
    await expect(note(page)).toHaveValue(after);
  };
  const listed = `${open}Tent\n${open}Stove`;

  await openBar(page);
  await select(page, 'Tent', 'Stove');
  await button(page, 'Checkboxes').click();
  await expect(note(page)).toHaveValue(listed);
  await both('Tent\nStove', listed);
  await expect(boxes(page)).toHaveCount(2);

  await tapBox(page, 'Tent');
  const ticked = `${done}Tent\n${open}Stove`;
  await expect(note(page)).toHaveValue(ticked);
  await both(listed, ticked);
  await expect(box(page, 'Tent')).toBeChecked();

  await page.waitForTimeout(1100);
  await caretAtEndOf(page, 'Stove');
  await note(page).press('Enter');
  const entered = `${ticked}\n${open}`;
  await expect(note(page)).toHaveValue(entered);
  await both(ticked, entered);
  await expect(boxes(page)).toHaveCount(3);

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const pasted = 'Rope\n☑ Map\n[ ] Lamp\n';
  await page.evaluate((text) => navigator.clipboard.writeText(text), pasted);
  await note(page).press('ControlOrMeta+v');
  await expect(note(page)).toHaveValue(entered + pasted);
  await expect(boxes(page)).toHaveCount(3);

  await select(page, 'nt', 'Sto');
  await note(page).press('Backspace');
  await expect(note(page)).toHaveValue(`${done}Teve\n${open}${pasted}`);
  await expect(boxes(page)).toHaveCount(2);

  await caretAtEndOf(page, 'Teve');
  await note(page).press('Delete');
  await expect(note(page)).toHaveValue(`${done}TeveRope\n☑ Map\n[ ] Lamp\n`);
  await expect(boxes(page)).toHaveCount(1);
  await expect(box(page, 'TeveRope')).toBeChecked();

  await pad(page).getByRole('tab', { name: 'Other' }).click();
  await expect(note(page)).toHaveValue('Just a note');
  await expect(boxes(page)).toHaveCount(0);
  await pad(page).getByRole('tab', { name: 'Trip' }).click();
  await expect(box(page, 'TeveRope')).toBeChecked();
});

test('boxes stay on their lines through wrapping and scrolling', async ({ page }) => {
  const lines = Array.from({ length: 30 }, (_, i) => `${i % 3 ? open : done}Item ${i + 1}${i % 4 === 1 ? `, ${long}` : ''}`);
  await start(page, { name: 'Packing', body: ['A plain heading that is long enough to wrap onto a second row of the pad, even on a laptop screen, yes', ...lines].join('\n') });
  await expect(boxes(page)).toHaveCount(30);
  await expect.poll(() => misaligned(page)).toMatchObject({ boxes: 30, onTheirLines: true, wrapsLikeTheNote: true });
  const taps = await boxes(page).evaluateAll((all) => all.map((b) => ({ width: b.getBoundingClientRect().width, height: b.getBoundingClientRect().height })));
  for (const t of taps) {
    expect(t.width).toBeGreaterThanOrEqual(44);
    expect(Math.round(t.height)).toBe(28);
  }
  await note(page).evaluate((el) => el.scrollTo({ top: 333 }));
  await expect.poll(() => misaligned(page)).toMatchObject({ boxes: 30, onTheirLines: true, wrapsLikeTheNote: true });
  await proofShot(page, 'checklist-wrapped-scrolled');
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  await proofShot(page, 'checklist-dark');
});

test('styled words stay under the caret on every line, however they wrap', async ({ page }) => {
  const [bold, italic, underline, strike, highlight] = ['\u206a', '\u206b', '\u206c', '\u206d', '\u206e'];
  const on = (style: string, words: string) => style + words + style;
  const lines = Array.from({ length: 24 }, (_, i) => `${i % 3 ? '' : `${i / 3 + 1}.\u2002`}To${on(bold, 'WAVE')} ${on(italic, 'fifty AV')}ffi ${on(underline, 'Type')} ${on(strike, on(bold, 'Yo'))} ${on(highlight, `the bus ${i} leaves`)} and ${long.slice(0, 7 * i)}`.replace(/^\d+\./, '1.'));
  await start(page, { name: 'Mix', body: 'Plain' }, { name: 'Styled', body: lines.join('\n') });
  await pad(page).getByRole('tab', { name: 'Styled' }).click();
  await atRest(page);
  await expect.poll(() => misaligned(page)).toMatchObject({ wordsUnderTheCaret: true, wrapsLikeTheNote: true });
  await note(page).evaluate((el) => el.scrollTo({ top: 200 }));
  await expect.poll(() => misaligned(page)).toMatchObject({ wordsUnderTheCaret: true, wrapsLikeTheNote: true });
});

test('a touch that starts on a box still scrolls the note and swipes between notes', async ({ page }) => {
  test.skip(!phone(page), 'touch gestures');
  const body = Array.from({ length: 30 }, (_, i) => `${open}Item ${i + 1}`).join('\n');
  await start(page, { name: 'Long', body }, { name: 'Other', body: 'Just a note' });
  await note(page).evaluate((el) => {
    el.blur();
    el.scrollTo({ top: 0 });
  });
  await atRest(page);
  const at = (await box(page, 'Item 6').boundingBox())!;
  const x = at.x + at.width / 2;
  const y = at.y + at.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', toX = x, toY = y) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: toX, y: toY }] });

  await send('touchStart');
  for (let i = 1; i <= 8; i++) await send('touchMove', x, y - 15 * i);
  await send('touchEnd');
  await expect.poll(() => note(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(50);
  await expect(note(page)).toHaveValue(body);

  await note(page).evaluate((el) => el.scrollTo({ top: 0 }));
  await expect.poll(() => misaligned(page).then((m) => m.onTheirLines)).toBe(true);
  await send('touchStart');
  for (let i = 1; i <= 8; i++) await send('touchMove', x + 25 * i);
  await send('touchEnd');
  await expect(note(page)).toHaveValue(body);
  await send('touchStart', x + 200);
  for (let i = 1; i <= 8; i++) await send('touchMove', x + 200 - 24 * i);
  await send('touchEnd');
  await expect(note(page)).toHaveValue('Just a note');
  await cdp.detach();
  await swipeAcross(page, note(page), 0.6);
  await expect(note(page)).toHaveValue(body);
});

test('offline, boxes show and cannot be toggled', async ({ page, context }) => {
  await start(page, { name: 'Groceries', body: `${open}Milk\n${done}Eggs` });
  await openBar(page);
  await context.setOffline(true);
  await expect(box(page, 'Milk')).toHaveAttribute('aria-disabled', 'true');
  await expect(button(page, 'Checkboxes')).toHaveAttribute('aria-disabled', 'true');
  await tapBox(page, 'Milk');
  await box(page, 'Eggs').focus();
  await page.keyboard.press('Space');
  await expect(box(page, 'Milk')).not.toBeChecked();
  await expect(box(page, 'Eggs')).toBeChecked();
  await expect(note(page)).toHaveValue(`${open}Milk\n${done}Eggs`);
  await context.setOffline(false);
});
