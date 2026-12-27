import { expect, test, type Page } from '@playwright/test';
import { clearPadTabs, DEV_USER_ID, firstNote, phone, proofShot, service, signIn } from './helpers';

const pad = (page: Page) => page.getByRole('dialog', { name: 'Scratch pad' });
const note = (page: Page) => pad(page).getByRole('textbox', { name: 'Scratch pad' });
const undo = (page: Page) => pad(page).getByRole('button', { name: 'Undo typing' });
const redo = (page: Page) => pad(page).getByRole('button', { name: 'Redo typing' });

async function openNote(page: Page, body = '') {
  const { error } = await service.from('scratch_tabs').insert({ id: crypto.randomUUID(), user_id: DEV_USER_ID, name: 'Notes', body });
  expect(error).toBeNull();
  await signIn(page);
  await page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true }).click();
  await expect(note(page)).toBeFocused();
  if (phone(page)) await expect(page.locator('.phone-keys')).toBeVisible();
}

async function typeKeys(page: Page, text: string) {
  if (!phone(page)) return page.keyboard.type(text);
  const keys = page.locator('.phone-keys');
  for (const ch of text) {
    if (ch === '\n') await keys.getByRole('button', { name: 'Return' }).tap();
    else if (ch === ' ') await keys.getByRole('button', { name: 'Space' }).tap();
    else {
      const key = keys.locator(`[data-ch="${ch}"]`);
      if (!(await key.count())) await keys.locator('[data-k="mode"]').tap();
      await key.tap();
    }
  }
}

const caretAt = (page: Page, at: number) => note(page).evaluate((el: HTMLTextAreaElement, pos) => el.setSelectionRange(pos, pos), at);
const caret = (page: Page) => note(page).evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]);
const holds = async (page: Page, body: string) => {
  await expect(note(page)).toHaveValue(body);
  await expect.poll(firstNote).toBe(body);
};

test.beforeEach(clearPadTabs);
test.afterEach(clearPadTabs);

test('scratch pad lists: return keeps a list going, and an empty item ends it', async ({ page }) => {
  await openNote(page);
  await typeKeys(page, '- milk\n');
  await expect(note(page)).toHaveValue('- milk\n- ');
  await typeKeys(page, 'eggs\nbread');
  await holds(page, '- milk\n- eggs\n- bread');
  expect(await caret(page)).toEqual([21, 21]);
  await proofShot(page, 'lists-continued');
  await typeKeys(page, '\n\n');
  await holds(page, '- milk\n- eggs\n- bread\n');

  await test.step('undo takes back the end of the list, then the new marker alone', async () => {
    await undo(page).click();
    await expect(note(page)).toHaveValue('- milk\n- eggs\n- bread\n- ');
    await undo(page).click();
    await holds(page, '- milk\n- eggs\n- bread');
    expect(await caret(page)).toEqual([21, 21]);
    await redo(page).click();
    await expect(note(page)).toHaveValue('- milk\n- eggs\n- bread\n- ');
    expect(await caret(page)).toEqual([24, 24]);
    await typeKeys(page, 'jam');
    await holds(page, '- milk\n- eggs\n- bread\n- jam');
  });
});

test('scratch pad lists: a marker you delete stays deleted', async ({ page }) => {
  await openNote(page);
  await typeKeys(page, '- milk\n');
  await expect(note(page)).toHaveValue('- milk\n- ');
  const deleteOnce = () => phone(page) ? page.locator('.phone-keys').getByRole('button', { name: 'Delete' }).tap() : page.keyboard.press('Backspace');
  await deleteOnce();
  await deleteOnce();
  await holds(page, '- milk\n');
  await typeKeys(page, '42');
  await holds(page, '- milk\n42');
});

test('scratch pad lists: numbers count up and the ones after them make room', async ({ page }) => {
  await openNote(page, '1. a\n2. b\n\n2. other');
  await caretAt(page, 4);
  await typeKeys(page, '\n');
  await expect(note(page)).toHaveValue('1. a\n2. \n3. b\n\n2. other');
  expect(await caret(page)).toEqual([8, 8]);
  await typeKeys(page, '42');
  await holds(page, '1. a\n2. 42\n3. b\n\n2. other');
  await proofShot(page, 'lists-renumbered');

  await undo(page).click();
  await undo(page).click();
  await holds(page, '1. a\n2. b\n\n2. other');
  expect(await caret(page)).toEqual([4, 4]);
});

test('scratch pad lists: a new item at the bottom of a long note stays in view', async ({ page }) => {
  const long = Array.from({ length: 40 }, (_, i) => `- line ${i + 1}`).join('\n');
  await openNote(page, long);
  await typeKeys(page, '\n');
  await holds(page, `${long}\n- `);
  await expect.poll(() => note(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThanOrEqual(1);
});

test('scratch pad lists: a pasted or dictated new line adds no marker', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openNote(page, '- milk');
  await page.evaluate(() => navigator.clipboard.writeText('\n'));
  await page.keyboard.press('ControlOrMeta+v');
  await holds(page, '- milk\n');

  await test.step('nor do dictation, the browser’s own undo or an unfinished composition', async () => {
    for (const init of [{ inputType: 'insertFromDictation' }, { inputType: 'historyUndo' }, { inputType: 'insertLineBreak', isComposing: true }]) {
      await note(page).fill('- milk');
      await note(page).evaluate((el: HTMLTextAreaElement, how) => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, '- milk\n');
        el.dispatchEvent(new InputEvent('input', { bubbles: true, ...how }));
      }, init);
      await holds(page, '- milk\n');
    }
  });
});
