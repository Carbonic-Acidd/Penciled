import { expect, test, type Page } from '@playwright/test';
import { atRest, clearPadTabs, DEV_USER_ID, phone, proofShot, service, signIn } from './helpers';

const pad = (page: Page) => page.getByRole('dialog', { name: 'Scratch pad' });
const note = (page: Page) => pad(page).getByRole('textbox', { name: 'Scratch pad' });
const tab = (page: Page, name: string) => pad(page).getByRole('tab', { name, exact: true });
const openPad = (page: Page) => page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true }).click();
const copies = (page: Page) => page.locator('.pad-peek');
const copyTexts = (page: Page) => page.locator('.pad-peek textarea').evaluateAll((all) => all.map((el) => (el as HTMLTextAreaElement).value).sort());
const shift = (page: Page) => page.locator('.pad-page:not(.pad-peek)').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
const rows = async () => (await service.from('scratch_tabs').select('body').eq('user_id', DEV_USER_ID).order('created_at')).data?.map((r) => r.body);

const LONG = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}: read the chapter and write two questions about it`).join('\n');
const PINK = '#f09a92';
const BLUE = '#84b4dc';
const NOTES = [
  { name: 'Groceries', color: PINK, body: 'Milk\nEggs\nBread' },
  { name: 'Lab', color: BLUE, body: 'Goggles\nClosed shoes' },
  { name: 'Lecture', color: null, body: LONG },
];

test.beforeEach(async () => {
  await clearPadTabs();
  const { error } = await service.from('scratch_tabs').insert(NOTES.map((t, i) => ({ ...t, id: crypto.randomUUID(), user_id: DEV_USER_ID, created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() })));
  expect(error).toBeNull();
});
test.afterEach(clearPadTabs);

async function start(page: Page) {
  await signIn(page);
  await page.evaluate(() => localStorage.removeItem('penciled.scratch-tab'));
  await openPad(page);
  await expect(tab(page, 'Groceries')).toHaveAttribute('aria-selected', 'true');
  await atRest(page);
}

async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const box = (await note(page).boundingBox())!;
  const middle = box.y + box.height / 2;
  let clock = Date.now() / 1000;
  let at = { x: 0, y: middle };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: { x: number; y: number; id: number }[], ms = 20) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points, timestamp: (clock += ms / 1000) });
  return {
    down: async (x: number, y = middle) => {
      at = { x, y };
      await send('touchStart', [{ ...at, id: 1 }]);
    },
    move: async (x: number, { y = at.y, steps = 8, ms = 20 } = {}) => {
      const from = at;
      for (let i = 1; i <= steps; i++) {
        at = { x: from.x + ((x - from.x) * i) / steps, y: from.y + ((y - from.y) * i) / steps };
        await send('touchMove', [{ ...at, id: 1 }], ms);
      }
    },
    secondDown: () => send('touchStart', [{ ...at, id: 1 }, { x: at.x, y: at.y + 60, id: 2 }]),
    up: () => send('touchEnd', []),
    cancel: () => send('touchCancel', []),
  };
}

const freeze = (page: Page, ms: number) => page.locator('.pad-view').evaluate((view, at) => {
  for (const a of view.getAnimations({ subtree: true })) {
    a.pause();
    a.currentTime = at;
  }
}, ms);

async function watchSlide(page: Page, act: () => Promise<unknown>) {
  await page.evaluate(() => {
    const seen = { min: 0, max: 0 };
    Object.assign(window, { seen });
    const tick = () => {
      const real = document.querySelector('.pad-page:not(.pad-peek)');
      if (!real) return;
      const x = new DOMMatrix(getComputedStyle(real).transform).m41;
      seen.min = Math.min(seen.min, x);
      seen.max = Math.max(seen.max, x);
      requestAnimationFrame(tick);
    };
    tick();
  });
  await act();
  await atRest(page);
  await expect(copies(page)).toHaveCount(0);
  return page.evaluate(() => (window as unknown as { seen: { min: number; max: number } }).seen);
}

async function expectSettled(page: Page, name: string) {
  await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
  await expect(copies(page)).toHaveCount(0);
  await expect.poll(() => shift(page)).toBe(0);
}

test('scratch pad swipe: the page follows the finger with the next note beside it, and lands ready to type', async ({ page }) => {
  test.skip(!phone(page), 'swiping is for touch');
  await start(page);
  const touch = await finger(page);
  const width = (await page.locator('.pad-page').boundingBox())!.width;

  await touch.down(320);
  await touch.move(140);
  await expect.poll(() => shift(page)).toBeCloseTo(-172, 0);
  expect(await copyTexts(page)).toEqual(['Goggles\nClosed shoes']);
  const beside = (await copies(page).boundingBox())!;
  const real = (await page.locator('.pad-page:not(.pad-peek)').boundingBox())!;
  expect(beside.x - (real.x + width)).toBeCloseTo(12, 0);
  expect(beside.y).toBeCloseTo(real.y, 0);
  await expect(note(page)).toHaveCount(1);
  await expect(copies(page)).toHaveAttribute('aria-hidden', 'true');
  expect(await copies(page).evaluate((el: HTMLElement) => el.inert && !el.querySelector('[aria-label], [role], [data-keys-mode]'))).toBe(true);
  await proofShot(page, 'swipe-1-mid-drag');

  await touch.up();
  await expectSettled(page, 'Lab');
  await expect(note(page)).toHaveValue('Goggles\nClosed shoes');
  await expect(note(page)).toBeFocused();
  await expect(page.locator('.phone-keys')).toBeVisible();
  await proofShot(page, 'swipe-2-landed');
  await page.locator('.phone-keys [data-ch="s"]').tap();
  await expect(note(page)).toHaveValue('Goggles\nClosed shoess');
  await expect.poll(rows).toEqual([NOTES[0].body, 'Goggles\nClosed shoess', LONG]);

  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  const again = await finger(page);
  await again.down(320);
  await again.move(170);
  expect(await copies(page).count()).toBe(1);
  await proofShot(page, 'swipe-4-dark-mid-drag');
  await again.cancel();
  await expectSettled(page, 'Lab');
});

test('scratch pad swipe: a short drag and a drag past the end spring back, and a flick turns', async ({ page }) => {
  test.skip(!phone(page), 'swiping is for touch');
  await start(page);
  const touch = await finger(page);

  await touch.down(300);
  await touch.move(200, { ms: 80 });
  expect(await shift(page)).toBeLessThan(-80);
  await touch.up();
  await expectSettled(page, 'Groceries');

  await touch.down(60);
  await touch.move(340);
  await expect(copies(page)).toHaveCount(0);
  expect(await shift(page)).toBeGreaterThan(40);
  expect(await shift(page)).toBeLessThan(110);
  await proofShot(page, 'swipe-3-resisting');
  await touch.up();
  await expectSettled(page, 'Groceries');

  await touch.down(300);
  await touch.move(220, { steps: 4 });
  await touch.move(219, { steps: 1, ms: 4 });
  await touch.up();
  await expectSettled(page, 'Lab');
});

test('scratch pad swipe: a vertical drag scrolls the note and turns nothing', async ({ page }) => {
  test.skip(!phone(page), 'swiping is for touch');
  await start(page);
  await tab(page, 'Lecture').tap();
  await expectSettled(page, 'Lecture');
  await note(page).evaluate((el) => (el.scrollTop = 400));
  const touch = await finger(page);
  await touch.down(200);
  await touch.move(190, { y: (await note(page).boundingBox())!.y + 20 });
  await expect(copies(page)).toHaveCount(0);
  expect(await shift(page)).toBe(0);
  await touch.up();
  await expect.poll(() => note(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(400);
  await expectSettled(page, 'Lecture');
});

test('scratch pad swipe: dragging a text selection sideways leaves the page still', async ({ page }) => {
  test.skip(!phone(page), 'swiping is for touch');
  await start(page);
  const touch = await finger(page);
  await touch.down(320);
  await note(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 4));
  await touch.move(80);
  await expect(copies(page)).toHaveCount(0);
  expect(await shift(page)).toBe(0);
  await touch.up();
  await expectSettled(page, 'Groceries');
});

test('scratch pad swipe: a second swipe while the first settles keeps every page in view and lands two notes on', async ({ page }) => {
  test.skip(!phone(page), 'swiping is for touch');
  await start(page);
  const touch = await finger(page);
  await touch.down(320);
  await touch.move(120);
  await touch.up();
  await freeze(page, 60);
  await expect(tab(page, 'Lab')).toHaveAttribute('aria-selected', 'true');
  expect(await copyTexts(page)).toEqual([NOTES[0].body]);
  const frozen = await shift(page);
  expect(frozen).toBeGreaterThan(50);

  await touch.down(320);
  expect(await shift(page)).toBeCloseTo(frozen, 0);
  await touch.move(120);
  await expect.poll(() => shift(page)).toBeCloseTo(frozen - 192, 0);
  expect(await copyTexts(page)).toEqual([LONG, NOTES[0].body].sort());
  await touch.up();
  await freeze(page, 30);
  expect(await copyTexts(page)).toEqual([NOTES[1].body, NOTES[0].body].sort());
  await page.locator('.pad-view').evaluate((view) => view.getAnimations({ subtree: true }).forEach((a) => a.play()));
  await expectSettled(page, 'Lecture');
  await expect(note(page)).toHaveValue(LONG);
  await expect(note(page)).toBeFocused();
});

test('scratch pad swipe: an interrupted drag leaves no copy and no shift', async ({ page }) => {
  test.skip(!phone(page), 'swiping is for touch');
  await start(page);
  const touch = await finger(page);
  const drag = async () => {
    await touch.down(320);
    await touch.move(120);
    await expect(copies(page)).toHaveCount(1);
  };

  await test.step('touchcancel', async () => {
    await drag();
    await touch.cancel();
    await expectSettled(page, 'Groceries');
  });
  await test.step('a second finger', async () => {
    await drag();
    await touch.secondDown();
    await expectSettled(page, 'Groceries');
    await touch.up();
    await expectSettled(page, 'Groceries');
  });
  await test.step('going offline', async () => {
    await drag();
    await page.context().setOffline(true);
    await expect(note(page)).toHaveAttribute('readonly', '');
    await expectSettled(page, 'Groceries');
    await touch.up();
    await expectSettled(page, 'Groceries');
    await page.context().setOffline(false);
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await expect(note(page)).not.toHaveAttribute('readonly', '');
  });
  await test.step('closing the pad', async () => {
    await drag();
    await page.keyboard.press('Escape');
    await expect(pad(page)).toHaveCount(0);
    await expect(copies(page)).toHaveCount(0);
    await touch.up();
    await openPad(page);
    await atRest(page);
    await expectSettled(page, 'Groceries');
  });
});

test('scratch pad swipe: tabs changed on another device drop the drag', async ({ page }) => {
  test.skip(!phone(page), 'swiping is for touch');
  await signIn(page);
  await page.evaluate(() => localStorage.removeItem('penciled.scratch-tab'));
  await expect(page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true })).toBeEnabled();
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  await page.route('**/rest/v1/scratch_tabs*', async (r) => {
    if (r.request().method() === 'GET') await held;
    await r.fallback();
  });
  await openPad(page);
  await atRest(page);
  await service.from('scratch_tabs').delete().eq('user_id', DEV_USER_ID).eq('name', 'Lab');
  const touch = await finger(page);
  await touch.down(320);
  await touch.move(120);
  await expect(copies(page)).toHaveCount(1);
  answer();
  await expect(tab(page, 'Lab')).toHaveCount(0);
  await expectSettled(page, 'Groceries');
  await touch.up();
  await expectSettled(page, 'Groceries');
});

test('scratch pad swipe: the copy beside a note being renamed shows its own name and color', async ({ page }) => {
  test.skip(!phone(page), 'swiping is for touch');
  await start(page);
  await pad(page).getByRole('button', { name: 'Edit tab' }).tap();
  await atRest(page);
  const touch = await finger(page);
  await touch.down(320);
  await touch.move(140);
  await expect(copies(page).locator('input')).toHaveValue('Lab');
  const ring = copies(page).locator('.pad-color[aria-pressed="true"]');
  await expect(ring).toHaveCount(1);
  await expect(ring.locator('svg')).toHaveCount(1);
  expect(await ring.evaluate((el: HTMLElement) => el.style.getPropertyValue('--c'))).toBe(BLUE);
  await proofShot(page, 'swipe-5-renaming-mid-drag');
  await touch.up();
  await expectSettled(page, 'Lab');
  await expect(pad(page).getByRole('textbox', { name: 'Tab name' })).toHaveValue('Lab');
});

test('scratch pad swipe: with reduced motion nothing moves, and the note still turns', async ({ page }) => {
  test.skip(!phone(page), 'swiping is for touch');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page);
  const touch = await finger(page);
  await touch.down(320);
  await touch.move(120);
  expect(await shift(page)).toBe(0);
  await expect(copies(page)).toHaveCount(0);
  await touch.up();
  await expectSettled(page, 'Lab');
  const seen = await watchSlide(page, () => tab(page, 'Groceries').tap());
  expect(seen).toEqual({ min: 0, max: 0 });
});

test('scratch pad swipe: tapping a tab slides the same way, in its direction', async ({ page }) => {
  await start(page);
  await expect(copies(page)).toHaveCount(0);
  const next = await watchSlide(page, () => tab(page, 'Lab').click());
  expect(next.max).toBeGreaterThan(100);
  expect(next.min).toBe(0);
  await expectSettled(page, 'Lab');

  const back = await watchSlide(page, () => tab(page, 'Groceries').click());
  expect(back.min).toBeLessThan(-100);
  expect(back.max).toBe(0);

  const far = await watchSlide(page, () => tab(page, 'Lecture').click());
  expect(far.max).toBeGreaterThan(100);
  expect(far.max).toBeLessThanOrEqual((await page.locator('.pad-page').boundingBox())!.width + 12);
  await expectSettled(page, 'Lecture');

  if (phone(page)) return;
  await tab(page, 'Lecture').focus();
  const arrowed = await watchSlide(page, () => page.keyboard.press('ArrowLeft'));
  expect(arrowed.min).toBeLessThan(-100);
  await expectSettled(page, 'Lab');
  await expect(tab(page, 'Lab')).toBeFocused();
});
