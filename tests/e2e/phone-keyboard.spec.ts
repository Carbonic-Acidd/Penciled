import { expect, test, type Page } from '@playwright/test';
import { PAGES } from '../../src/components/sketch-keyboard/keyboard-pages';
import { atRest, clearPadTabs, DEV_USER_ID, firstNote, openAddSheet, phone, proofShot, service, signIn, touchPullSheet } from './helpers';

const TITLE = 'E2E keys';
const keys = (page: Page) => page.locator('.sketch-keys');
const systemKey = (page: Page) => keys(page).getByRole('button', { name: 'Phone keyboard' });

async function clearEvents() {
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
}

function pageOf(ch: string, shown: string) {
  const holds = (name: string) => PAGES[name as keyof typeof PAGES].join('').includes(ch);
  return holds(shown) ? shown : Object.keys(PAGES).find(holds)!;
}

async function typeOnKeys(page: Page, text: string) {
  const turn = (kind: 'mode' | 'more') => keys(page).locator(`[data-k="${kind}"]`).tap();
  let shown: string = 'letters';
  for (const ch of text) {
    const next = pageOf(ch, shown);
    if (next !== shown && (next === 'letters' || shown === 'letters')) await turn('mode');
    if (next !== 'letters' && next !== (shown === 'letters' ? 'numbers' : shown)) await turn('more');
    shown = next;
    await keys(page).locator(`[data-ch=${JSON.stringify(ch)}]`).tap();
  }
}

async function raiseSystemKeyboard(page: Page, height: number) {
  await page.evaluate((height) => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => innerHeight - height });
    visualViewport!.dispatchEvent(new Event('resize'));
  }, height);
}

type SheetFrame = { top: number; bottom: number; restingTop: number; keysTop: number | null; dimBottom: number; footer: number; typing: boolean };

async function watchSheet(page: Page) {
  await page.evaluate(() => {
    const seen: SheetFrame[] = [];
    Object.assign(window, { sheetFrames: seen });
    const tick = () => {
      const sheet = document.querySelector('.modal');
      if (!sheet) return;
      const { top, bottom } = sheet.getBoundingClientRect();
      seen.push({
        top,
        bottom,
        restingTop: top - new DOMMatrix(getComputedStyle(sheet).transform).m42,
        keysTop: document.querySelector('.phone-keys')?.getBoundingClientRect().top ?? null,
        dimBottom: document.querySelector('.modal-backdrop')!.getBoundingClientRect().bottom,
        footer: document.querySelector('.pad-foot')!.getBoundingClientRect().bottom - top,
        typing: document.activeElement instanceof HTMLTextAreaElement,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

const sheetFrames = (page: Page) => page.evaluate(() => (window as unknown as { sheetFrames: SheetFrame[] }).sheetFrames);

async function openPad(page: Page) {
  await signIn(page);
  await page.getByRole('button', { name: 'Scratch pad' }).tap();
  await expect(keys(page)).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
  await atRest(page);
}

test.beforeEach(({ page }) => test.skip(!phone(page), 'the notebook keyboard is for phones'));
test.beforeEach(clearEvents);
test.afterEach(clearEvents);
test.afterEach(clearPadTabs);

test('phone keyboard: a link with every kind of character can be typed and saved', async ({ page }) => {
  await signIn(page);
  await page.goto('/events/new');
  await page.getByLabel('Title').fill(`${TITLE} link`);
  await page.getByRole('button', { name: 'Add Link' }).tap();
  const link = page.getByLabel('Link');
  await expect(link).toBeFocused();
  const url = 'https://a.edu/my_page?id=7%20b+c~d';
  const [start, rest] = url.split(/(?<==)/);
  await typeOnKeys(page, start);
  await proofShot(page, 'keys-symbols');
  await keys(page).locator('[data-k="mode"]').tap();
  await typeOnKeys(page, rest);
  await expect(link).toHaveValue(url);
  await page.getByRole('button', { name: 'Save' }).tap();
  await expect.poll(async () => (await service.from('events').select('link').eq('user_id', DEV_USER_ID).eq('title', `${TITLE} link`).maybeSingle()).data?.link).toBe(url);
});

test('phone keyboard: any field can switch to the phone’s own keyboard for accents and emoji', async ({ page }) => {
  await signIn(page);
  await page.goto('/events/new');
  const title = page.getByLabel('Title');
  await title.tap();
  await expect(keys(page)).toBeVisible();
  await title.fill(`${TITLE} Jos lunch`);
  await title.evaluate((el: HTMLInputElement) => el.setSelectionRange(12, 12));
  await proofShot(page, 'keys-switch');

  await test.step('it takes over with the field focused and the caret where it was', async () => {
    await systemKey(page).tap();
    await expect(keys(page)).toHaveCount(0);
    await expect(title).toBeFocused();
    await expect(title).not.toHaveAttribute('inputmode', 'none');
    await page.keyboard.insertText('é 🎉');
    await expect(title).toHaveValue(`${TITLE} José 🎉 lunch`);
  });
  await test.step('tapping inside the field keeps it', async () => {
    await title.tap();
    await expect(title).not.toHaveAttribute('inputmode', 'none');
    await expect(keys(page)).toHaveCount(0);
  });
  await test.step('the notebook keys come back for the next field, and for this one later', async () => {
    await page.getByRole('button', { name: 'Add Location' }).tap();
    await expect(page.getByLabel('Location')).toBeFocused();
    await expect(keys(page)).toBeVisible();
    await title.tap();
    await expect(title).toHaveAttribute('inputmode', 'none');
    await expect(keys(page)).toBeVisible();
  });
  await page.getByRole('button', { name: 'Save' }).tap();
  await expect.poll(async () => (await service.from('events').select('title').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`).maybeSingle()).data?.title).toBe(`${TITLE} José 🎉 lunch`);
});

test('phone keyboard: a link field gets the phone’s link keyboard', async ({ page }) => {
  await signIn(page);
  await page.goto('/events/new');
  await page.getByRole('button', { name: 'Add Link' }).tap();
  await systemKey(page).tap();
  await expect(page.getByLabel('Link')).toBeFocused();
  await expect(page.getByLabel('Link')).toHaveAttribute('inputmode', 'url');
});

test('phone keyboard: the scratch pad stays above the phone’s own keyboard and keeps the caret', async ({ page }) => {
  await clearPadTabs();
  await service.from('scratch_tabs').insert({ id: crypto.randomUUID(), user_id: DEV_USER_ID, name: 'Notes', body: 'Caf at noon' });
  await signIn(page);
  await page.getByRole('button', { name: 'Scratch pad' }).tap();
  const pad = page.getByRole('dialog').getByRole('textbox', { name: 'Scratch pad' });
  await expect(keys(page)).toBeVisible();
  await pad.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3, 3));
  await systemKey(page).tap();
  await expect(pad).toBeFocused();
  await expect(pad).not.toHaveAttribute('inputmode', 'none');
  await page.keyboard.insertText('é');
  await expect(pad).toHaveValue('Café at noon');
  await expect.poll(firstNote).toBe('Café at noon');
  await raiseSystemKeyboard(page, 336);
  const top = page.viewportSize()!.height - 336;
  await expect.poll(async () => {
    const box = (await page.getByRole('dialog').getByRole('status').boundingBox())!;
    return box.y + box.height;
  }).toBeLessThanOrEqual(top);
  expect((await pad.boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await proofShot(page, 'pad-system-keyboard');
});

test('phone keyboard: swiping the scratch pad down carries the keys with it', async ({ page }) => {
  await openPad(page);
  const screen = page.viewportSize()!.height;
  const together = (seen: SheetFrame[]) => {
    const onScreen = seen.filter((f) => f.top < screen);
    expect(onScreen.filter((f) => f.keysTop === null || Math.abs(f.keysTop - f.bottom) > 1)).toEqual([]);
    expect(onScreen.filter((f) => f.dimBottom < screen)).toEqual([]);
  };

  await test.step('a short, slow pull springs both back, still typing', async () => {
    await watchSheet(page);
    await touchPullSheet(page, 60, { slow: true });
    await atRest(page);
    const seen = await sheetFrames(page);
    together(seen);
    expect(Math.max(...seen.map((f) => f.top - seen[0].top))).toBeGreaterThan(50);
    expect(seen.at(-1)).toEqual(seen[0]);
    expect(seen.at(-1)!.typing).toBe(true);
  });
  await test.step('a key tapped while they spring back leaves the next tap on the right key', async () => {
    const g = (await keys(page).locator('[data-ch="g"]').boundingBox())!;
    await page.waitForTimeout(1100);
    await touchPullSheet(page, 140, { slow: true });
    await page.touchscreen.tap(g.x + g.width / 2, page.viewportSize()!.height - 30);
    await atRest(page);
    await page.touchscreen.tap(g.x + g.width / 2, g.y + g.height / 2);
    await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Scratch pad' })).toHaveValue(/g$/i);
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
  });
  await test.step('a long pull takes both off the bottom of the screen', async () => {
    await watchSheet(page);
    await touchPullSheet(page, 200);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(keys(page)).toHaveCount(0);
    const seen = await sheetFrames(page);
    together(seen);
    expect(seen.at(-1)!.top).toBeGreaterThan(screen * 0.8);
  });
});

test('phone keyboard: swiping the scratch pad down puts the phone’s own keyboard away without a jump', async ({ page }) => {
  await openPad(page);
  await systemKey(page).tap();
  await raiseSystemKeyboard(page, 336);
  await atRest(page);
  await page.evaluate(() => document.addEventListener('focusout', () => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => innerHeight });
    visualViewport!.dispatchEvent(new Event('resize'));
  }));
  await watchSheet(page);
  await touchPullSheet(page, 200);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const seen = await sheetFrames(page);
  const screen = page.viewportSize()!.height;
  expect(seen.filter((f) => Math.abs(f.restingTop - seen[0].restingTop) > 1)).toEqual([]);
  expect(seen.filter((f) => Math.abs(f.footer - seen[0].footer) > 1)).toEqual([]);
  expect(seen.filter((f) => !f.typing && f.dimBottom < screen)).toEqual([]);
  expect(seen.at(-1)!.typing).toBe(false);
  expect(seen.at(-1)!.top).toBeGreaterThan(screen * 0.8);
});

test('phone keyboard: quick add takes accents and emoji, and its notebook keys are back next time', async ({ page }) => {
  await signIn(page);
  await openAddSheet(page);
  const field = page.getByLabel('Quick add');
  await field.fill(`${TITLE} Jos tomorrow 3pm`);
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(12, 12));
  await proofShot(page, 'quick-add-keys');
  await systemKey(page).tap();
  await expect(keys(page)).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(field).not.toHaveAttribute('inputmode', 'none');
  await page.keyboard.insertText('é 🎉');
  await expect(field).toHaveValue(`${TITLE} José 🎉 tomorrow 3pm`);
  await raiseSystemKeyboard(page, 336);
  await proofShot(page, 'quick-add-system-keyboard');
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).tap();
  await expect.poll(async () => (await service.from('events').select('title').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`).maybeSingle()).data?.title).toBe(`${TITLE} José 🎉`);
  await openAddSheet(page);
  await expect(keys(page)).toBeVisible();
  await expect(field).toHaveAttribute('inputmode', 'none');
});

test('phone keyboard: the last field on a page stays in view above the phone’s own keyboard', async ({ page }) => {
  await signIn(page);
  await page.goto('/events/new');
  for (const name of ['Add Location', 'Add Notes', 'Add Link']) await page.getByRole('button', { name }).tap();
  const link = page.getByLabel('Link');
  await systemKey(page).tap();
  await expect(link).toBeFocused();
  await raiseSystemKeyboard(page, 380);
  const top = page.viewportSize()!.height - 380;
  await expect.poll(async () => {
    const box = (await link.boundingBox())!;
    return box.y + box.height;
  }).toBeLessThanOrEqual(top);
  await proofShot(page, 'link-system-keyboard');
});

test('phone keyboard: turning to the symbols never leaves a key announced as a toggle', async ({ page }) => {
  await signIn(page);
  await page.goto('/events/new');
  await page.getByLabel('Title').tap();
  await expect(keys(page).getByRole('button', { name: 'Shift' })).toHaveAttribute('aria-pressed', 'true');
  await keys(page).getByRole('button', { name: 'Numbers and symbols' }).tap();
  await expect(keys(page).getByRole('button', { name: 'More symbols' })).not.toHaveAttribute('aria-pressed');
});
