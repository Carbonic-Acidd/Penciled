import { expect, test, type Page } from '@playwright/test';
import { atRest, clearPadTabs, DEV_USER_ID, phone, proofShot, pullSheet, service, signIn, swipeAcross } from './helpers';

const rows = async () => (await service.from('scratch_tabs').select('name, color, body').eq('user_id', DEV_USER_ID).order('created_at')).data ?? [];
const pad = (page: Page) => page.getByRole('dialog', { name: 'Scratch pad' });
const note = (page: Page) => pad(page).getByRole('textbox', { name: 'Scratch pad' });
const tab = (page: Page, name: string) => pad(page).getByRole('tab', { name, exact: true });
const openPad = (page: Page) => page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true }).click();

async function closePad(page: Page) {
  if (phone(page)) await pullSheet(page);
  else await page.keyboard.press('Escape');
  await expect(pad(page)).toHaveCount(0);
}

async function seedTabs(...tabs: { name: string; color?: string; body?: string }[]) {
  const { error } = await service.from('scratch_tabs').insert(tabs.map((t, i) => ({
    color: null, body: '', ...t, id: crypto.randomUUID(), user_id: DEV_USER_ID, created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  })));
  expect(error).toBeNull();
}

const buttonsTakeNoFocusLikeIPhone = (page: Page) => page.evaluate(() => document.addEventListener('mousedown', (e) => {
  if (e.target instanceof Element && e.target.closest('button')) e.preventDefault();
}, true));

const names = (page: Page) => pad(page).getByRole('tab').allTextContents();

async function dragTab(page: Page, name: string, onto: string, { hold = 500, toEdge = false, midway = async () => {} } = {}) {
  await atRest(page);
  const from = (await tab(page, name).boundingBox())!;
  const to = (await tab(page, onto).boundingBox())!;
  const x = from.x + 20;
  const y = from.y + from.height / 2;
  const strip = (await pad(page).locator('.divider-strip').boundingBox())!;
  const by = toEdge ? strip.x + strip.width - 15 - x : to.x > from.x ? to.x + to.width - (from.x + from.width) : to.x - from.x;
  const steps = 12;
  if (!phone(page)) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) await page.mouse.move(x + (by * i) / steps, y);
    await midway();
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x: at, y }] });
  await send('touchStart', x);
  await page.waitForTimeout(hold);
  for (let i = 1; i <= steps; i++) {
    await send('touchMove', x + (by * i) / steps);
    await page.waitForTimeout(16);
  }
  await midway();
  await send('touchEnd');
  await cdp.detach();
}

const heldTab = (page: Page) => pad(page).evaluate((el) => {
  const held = el.querySelector('[role="tab"][data-held]')!;
  const look = getComputedStyle(held);
  const line = parseFloat(look.borderTopWidth);
  const gap = el.querySelector('.pad-page')!.getBoundingClientRect().top - held.getBoundingClientRect().bottom;
  const evenCorners = look.borderBottomLeftRadius === look.borderTopLeftRadius && look.borderBottomRightRadius === look.borderTopRightRadius;
  if (look.borderBottomWidth === look.borderTopWidth && gap > 0) return evenCorners ? 'lifted, closed, even corners' : 'lifted, closed';
  return look.borderBottomWidth === '0px' && gap <= -line ? 'joined to the page' : 'open, off the page';
});

test.beforeEach(clearPadTabs);
test.afterEach(clearPadTabs);

test('scratch pad: typing in a note another device changed keeps that device’s text in its own tab', async ({ page }) => {
  await seedTabs({ name: 'Groceries', body: 'milk' });
  await signIn(page);
  await openPad(page);
  await expect(note(page)).toHaveValue('milk');
  await service.from('scratch_tabs').update({ body: 'milk\neggs from my phone' }).eq('user_id', DEV_USER_ID).eq('name', 'Groceries').throwOnError();
  await note(page).fill('milk and bread from my laptop');
  await expect(pad(page).getByRole('status')).toHaveText('Saved');
  await expect(note(page)).toHaveValue('milk and bread from my laptop');
  await proofShot(page, 'both-notes-kept');
  await note(page).press('End');
  await note(page).pressSequentially(' too');
  await expect.poll(rows).toEqual([
    { name: 'Groceries', color: null, body: 'milk and bread from my laptop too' },
    { name: 'Groceries (other device)', color: null, body: 'milk\neggs from my phone' },
  ]);
  await tab(page, 'Groceries (other device)').click();
  await expect(note(page)).toHaveValue('milk\neggs from my phone');
  await proofShot(page, 'other-device-note');
});

test('scratch pad tabs: the old note is the first tab; add, name, color and switch', async ({ page }) => {
  await signIn(page);
  await openPad(page);
  await expect(tab(page, 'Notes')).toHaveAttribute('aria-selected', 'true');
  await expect(note(page)).toHaveValue('Ask about the lab extension.');
  await proofShot(page, 'pad-one-note');

  await test.step('+ opens a new tab, ready to type', async () => {
    await pad(page).getByRole('button', { name: 'New tab' }).click();
    await expect(tab(page, 'Note 2')).toHaveAttribute('aria-selected', 'true');
    await expect(note(page)).toBeFocused();
    await note(page).fill('Milk\nEggs\nCoffee filters');
  });
  await test.step('name and color it', async () => {
    await pad(page).getByRole('button', { name: 'Edit tab' }).click();
    await pad(page).getByRole('textbox', { name: 'Tab name' }).fill('Groceries');
    await pad(page).getByRole('button', { name: 'Pink' }).click();
    await expect(tab(page, 'Groceries')).toHaveAttribute('aria-selected', 'true');
    await expect(pad(page).getByRole('button', { name: 'Pink' })).toHaveAttribute('aria-pressed', 'true');
    await proofShot(page, 'pad-edit-tab');
    await pad(page).getByRole('textbox', { name: 'Tab name' }).press('Enter');
    await expect(pad(page).getByRole('textbox', { name: 'Tab name' })).toHaveCount(0);
  });
  await test.step('each tab keeps its own text', async () => {
    await tab(page, 'Notes').click();
    await expect(note(page)).toHaveValue('Ask about the lab extension.');
    await tab(page, 'Groceries').click();
    await expect(note(page)).toHaveValue('Milk\nEggs\nCoffee filters');
    await expect.poll(rows).toEqual([
      { name: 'Notes', color: null, body: 'Ask about the lab extension.' },
      { name: 'Groceries', color: '#f09a92', body: 'Milk\nEggs\nCoffee filters' },
    ]);
  });
  await test.step('it opens on the tab used last, after a reload too', async () => {
    await closePad(page);
    await page.reload();
    await openPad(page);
    await expect(tab(page, 'Groceries')).toHaveAttribute('aria-selected', 'true');
    await expect(note(page)).toHaveValue('Milk\nEggs\nCoffee filters');
  });
});

test('scratch pad tabs: on a phone, tapping the name brings up the keys and everything stays in view', async ({ page }) => {
  test.skip(!phone(page), 'the notebook keyboard is for phones');
  await seedTabs({ name: 'Groceries', body: 'Milk\nEggs\nCoffee filters\nSomething green', color: '#f09a92' }, { name: 'Lab' });
  await signIn(page);
  await openPad(page);
  await tab(page, 'Groceries').tap();
  await expect(page.locator('.phone-keys')).toHaveCount(0);
  await pad(page).getByRole('button', { name: 'Edit tab' }).tap();
  await expect(page.locator('.phone-keys')).toHaveCount(0);
  const name = pad(page).getByRole('textbox', { name: 'Tab name' });
  await name.tap();
  await page.waitForTimeout(300);
  const keys = page.locator('.phone-keys');
  await expect(keys).toBeVisible();
  await expect(name).toBeFocused();
  const top = (await keys.boundingBox())!.y;
  for (const part of [tab(page, 'Groceries'), name, pad(page).getByRole('button', { name: 'Green' }), note(page)]) {
    const box = (await part.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(top);
  }
  expect((await note(page).boundingBox())!.height).toBeGreaterThanOrEqual(112);
  await proofShot(page, 'pad-rename-keys');
  await keys.locator('[data-ch="s"]').tap();
  await expect(tab(page, 'Groceriess')).toBeVisible();

  await name.fill('x'.repeat(39));
  for (let i = 0; i < 4; i++) await keys.locator('[data-ch="s"]').tap();
  await expect(name).toHaveValue(`${'x'.repeat(39)}s`);
  await expect.poll(async () => (await rows())[0].name).toBe(`${'x'.repeat(39)}s`);
});

test('scratch pad tabs: swiping the note goes to the next or previous one, and never turns the calendar', async ({ page }) => {
  test.skip(!phone(page), 'swiping is for touch');
  await seedTabs({ name: 'Groceries', body: 'Milk\nEggs', color: '#f09a92' }, { name: 'Lab', body: 'Goggles', color: '#84b4dc' }, { name: 'Gifts', body: 'Socks' });
  await signIn(page);
  await page.evaluate(() => localStorage.removeItem('penciled.scratch-tab'));
  const month = page.locator('.cal-h1');
  const shown = await month.innerText();
  await openPad(page);
  const swipeTo = async (share: number, name: string, body: string) => {
    await swipeAcross(page, note(page), share);
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    await expect(note(page)).toHaveValue(body);
    await expect(month).toHaveText(shown);
  };
  await expect(tab(page, 'Groceries')).toHaveAttribute('aria-selected', 'true');
  await proofShot(page, 'pad-swipe-1-first');
  await swipeTo(-0.6, 'Lab', 'Goggles');
  await proofShot(page, 'pad-swipe-2-next');
  await swipeTo(-0.6, 'Gifts', 'Socks');

  await test.step('it stops at the last and first notes', async () => {
    await swipeTo(-0.6, 'Gifts', 'Socks');
    await swipeTo(0.6, 'Lab', 'Goggles');
    await swipeTo(0.6, 'Groceries', 'Milk\nEggs');
    await swipeTo(0.6, 'Groceries', 'Milk\nEggs');
  });
  await test.step('a short swipe, or dragging to select text, stays on the note', async () => {
    await swipeTo(-0.1, 'Groceries', 'Milk\nEggs');
    await swipeAcross(page, note(page), -0.6, () => note(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 4)));
    await expect(tab(page, 'Groceries')).toHaveAttribute('aria-selected', 'true');
  });
  await test.step('it opens again on the note you swiped to', async () => {
    await swipeTo(-0.6, 'Lab', 'Goggles');
    await closePad(page);
    await openPad(page);
    await expect(tab(page, 'Lab')).toHaveAttribute('aria-selected', 'true');
  });
});

test('scratch pad tabs: swiping between notes keeps the keys up and types in the note you land on', async ({ page }) => {
  test.skip(!phone(page), 'the notebook keyboard is for phones');
  const long = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join('\n');
  await seedTabs({ name: 'Groceries', body: 'Milk', color: '#f09a92' }, { name: 'Lab', body: 'Goggles', color: '#84b4dc' }, { name: 'Lecture', body: long });
  await signIn(page);
  await page.evaluate(() => localStorage.removeItem('penciled.scratch-tab'));
  await openPad(page);
  const keys = page.locator('.phone-keys');
  const swipeTo = async (share: number, name: string, body: string) => {
    await swipeAcross(page, note(page), share);
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    await expect(note(page)).toHaveValue(body);
  };
  await expect(keys).toBeVisible();
  await atRest(page);
  await page.evaluate(() => {
    const keysAtStart = document.querySelector('.sketch-keys')!;
    const top = keysAtStart.getBoundingClientRect().top;
    Object.assign(window, { keysMoved: false });
    const tick = () => {
      if (!keysAtStart.isConnected || Math.abs(keysAtStart.getBoundingClientRect().top - top) > 1) Object.assign(window, { keysMoved: true });
      requestAnimationFrame(tick);
    };
    tick();
  });
  await proofShot(page, 'pad-swipe-keys-1-before');

  await test.step('to the next note', async () => {
    await swipeTo(-0.6, 'Lab', 'Goggles');
    await expect(note(page)).toBeFocused();
    await keys.locator('[data-ch="s"]').tap();
    await expect(note(page)).toHaveValue('Goggless');
    await proofShot(page, 'pad-swipe-keys-2-next');
  });
  await test.step('to a long note, with its end in view', async () => {
    await swipeTo(-0.6, 'Lecture', long);
    expect(await note(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThanOrEqual(1);
  });
  await test.step('and back', async () => {
    await swipeTo(0.6, 'Lab', 'Goggless');
    await swipeTo(0.6, 'Groceries', 'Milk');
    await keys.locator('[data-ch="s"]').tap();
    await expect(note(page)).toHaveValue('Milks');
  });
  expect(await page.evaluate(() => (window as unknown as { keysMoved: boolean }).keysMoved)).toBe(false);
  await expect.poll(async () => (await rows()).map((r) => r.body)).toEqual(['Milks', 'Goggless', long]);

  await test.step('keys that are away stay away, and the note shows from its top', async () => {
    await tab(page, 'Lab').tap();
    await expect(keys).toHaveCount(0);
    await swipeTo(-0.6, 'Lecture', long);
    await expect(keys).toHaveCount(0);
    expect(await note(page).evaluate((el) => el.scrollTop)).toBe(0);
  });
});

test('scratch pad tabs: swiping keeps the phone’s own keyboard, and swiping while renaming a tab keeps the keys', async ({ page }) => {
  test.skip(!phone(page), 'the notebook keyboard is for phones');
  await seedTabs({ name: 'Groceries', body: 'Milk' }, { name: 'Lab', body: 'Goggles' });
  await signIn(page);
  await page.evaluate(() => localStorage.removeItem('penciled.scratch-tab'));
  await openPad(page);
  const keys = page.locator('.phone-keys');

  await test.step('renaming', async () => {
    await pad(page).getByRole('button', { name: 'Edit tab' }).tap();
    await pad(page).getByRole('textbox', { name: 'Tab name' }).tap();
    await expect(keys).toBeVisible();
    await swipeAcross(page, note(page), -0.6);
    await expect(note(page)).toBeFocused();
    await keys.locator('[data-ch="s"]').tap();
    await expect(note(page)).toHaveValue('Goggless');
    await pad(page).getByRole('button', { name: 'Edit tab' }).tap();
  });
  await test.step('the phone’s own keyboard', async () => {
    await note(page).tap();
    await keys.getByRole('button', { name: 'Phone keyboard' }).tap();
    await expect(keys).toHaveCount(0);
    await page.evaluate(() => {
      Object.assign(window, { lostFocus: 0 });
      document.addEventListener('focusout', () => Object.assign(window, { lostFocus: 1 }));
    });
    await swipeAcross(page, note(page), 0.6);
    await expect(note(page)).toHaveValue('Milk');
    await expect(note(page)).toBeFocused();
    await expect(note(page)).not.toHaveAttribute('inputmode', 'none');
    await page.keyboard.insertText('é');
    await expect(note(page)).toHaveValue('Milké');
    await expect(keys).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { lostFocus: number }).lostFocus)).toBe(0);
  });
});

test('scratch pad tabs: a new tab and an undone delete keep the keys up', async ({ page }) => {
  test.skip(!phone(page), 'the notebook keyboard is for phones');
  await seedTabs({ name: 'Groceries', body: 'Milk' }, { name: 'Lab', body: 'Goggles' });
  await signIn(page);
  await openPad(page);
  const keys = page.locator('.phone-keys');
  await buttonsTakeNoFocusLikeIPhone(page);
  await note(page).tap();
  await pad(page).getByRole('button', { name: 'New tab' }).tap();
  await expect(tab(page, 'Note 3')).toHaveAttribute('aria-selected', 'true');
  await page.waitForTimeout(300);
  await expect(keys).toBeVisible();
  await expect(note(page)).toBeFocused();
  await pad(page).getByRole('button', { name: 'Edit tab' }).tap();
  await pad(page).getByRole('button', { name: 'Delete tab' }).tap();
  await expect(tab(page, 'Note 3')).toHaveCount(0);
  await note(page).tap();
  await expect(keys).toBeVisible();
  await pad(page).getByRole('button', { name: 'Undo', exact: true }).tap();
  await expect(tab(page, 'Note 3')).toHaveAttribute('aria-selected', 'true');
  await page.waitForTimeout(300);
  await expect(keys).toBeVisible();
  await expect(note(page)).toBeFocused();
});

test('scratch pad tabs: a long note opened from its tab shows from its top', async ({ page }) => {
  const long = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}`).join('\n');
  await seedTabs({ name: 'Groceries', body: 'Milk' }, { name: 'Lecture', body: long });
  await signIn(page);
  await page.evaluate(() => localStorage.removeItem('penciled.scratch-tab'));
  await openPad(page);
  if (phone(page)) await buttonsTakeNoFocusLikeIPhone(page);
  await expect(note(page)).toBeFocused();
  await tab(page, 'Lecture').click();
  await expect(note(page)).toHaveValue(long);
  if (phone(page)) await expect(page.locator('.phone-keys')).toHaveCount(0);
  else await expect(note(page)).toBeFocused();
  await atRest(page);
  expect(await note(page).evaluate((el) => el.scrollTop)).toBe(0);
});

test('scratch pad tabs: swiping offline puts the keys away, and they come back with the connection', async ({ page }) => {
  test.skip(!phone(page), 'the notebook keyboard is for phones');
  await seedTabs({ name: 'Groceries', body: 'Milk' }, { name: 'Lab', body: 'Goggles' });
  await signIn(page);
  await page.evaluate(() => localStorage.removeItem('penciled.scratch-tab'));
  await openPad(page);
  const keys = page.locator('.phone-keys');
  await expect(keys).toBeVisible();
  await page.context().setOffline(true);
  await expect(note(page)).toHaveAttribute('readonly', '');
  await swipeAcross(page, note(page), -0.6);
  await expect(note(page)).toHaveValue('Goggles');
  await expect(keys).toHaveCount(0);
  await page.context().setOffline(false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(note(page)).not.toHaveAttribute('readonly', '');
  await note(page).tap();
  await keys.locator('[data-ch="s"]').tap();
  await expect(note(page)).toHaveValue('Goggless');
});

test('scratch pad tabs: delete with undo; the last tab can’t be deleted; an empty name keeps the old one', async ({ page }) => {
  await seedTabs({ name: 'Groceries', body: 'Milk', color: '#f09a92' }, { name: 'Lab' });
  await signIn(page);
  await openPad(page);
  await tab(page, 'Groceries').click();
  await pad(page).getByRole('button', { name: 'Edit tab' }).click();
  await pad(page).getByRole('textbox', { name: 'Tab name' }).fill('');
  await expect(tab(page, 'Groceries')).toBeVisible();
  await pad(page).getByRole('button', { name: 'Delete tab' }).click();
  await expect(tab(page, 'Groceries')).toHaveCount(0);
  await expect(tab(page, 'Lab')).toHaveAttribute('aria-selected', 'true');
  await expect(pad(page).getByRole('button', { name: 'Delete tab' })).toHaveCount(0);
  await expect(pad(page).getByRole('button', { name: 'Undo', exact: true })).toBeFocused();
  await expect.poll(rows).toEqual([{ name: 'Lab', color: null, body: '' }]);
  await proofShot(page, 'pad-deleted');
  await pad(page).getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(tab(page, 'Groceries')).toHaveAttribute('aria-selected', 'true');
  await expect(note(page)).toHaveValue('Milk');
  await expect.poll(rows).toEqual([{ name: 'Groceries', color: '#f09a92', body: 'Milk' }, { name: 'Lab', color: null, body: '' }]);

  await service.from('scratch_tabs').delete().eq('user_id', DEV_USER_ID).eq('name', 'Lab');
  await closePad(page);
  await page.reload();
  await openPad(page);
  await expect(pad(page).getByRole('tab')).toHaveCount(1);
  await pad(page).getByRole('button', { name: 'Edit tab' }).click();
  await expect(pad(page).getByRole('textbox', { name: 'Tab name' })).toBeVisible();
  await expect(pad(page).getByRole('button', { name: 'Delete tab' })).toHaveCount(0);
});

test('scratch pad tabs: many long names stay inside the sheet, and the arrow keys walk through them', async ({ page }) => {
  const names = ['Groceries', 'Lab report', 'A really long tab name that keeps going', 'Club ideas', 'Books', 'Apartment hunting', 'Gifts', 'Summer'];
  const colors = ['#f09a92', '#84b4dc', '#93c08a', '#fcd056', undefined, '#b79bd9', '#f0a35e', undefined];
  await seedTabs(...names.map((name, i) => ({ name, color: colors[i], body: `${name}: first line\nand a second one` })));
  await signIn(page);
  await openPad(page);
  await tab(page, 'Groceries').click();
  await proofShot(page, 'pad-many-tabs');
  await tab(page, 'Groceries').focus();
  await page.keyboard.press('End');
  await expect(tab(page, 'Summer')).toBeFocused();
  await expect(tab(page, 'Summer')).toBeInViewport({ ratio: 0.9 });
  await expect(note(page)).toHaveValue(/^Summer/);
  await page.keyboard.press('ArrowRight');
  await expect(tab(page, 'Groceries')).toBeFocused();
  await expect(tab(page, 'Groceries')).toBeInViewport({ ratio: 0.9 });
  const overflow = await page.locator('.modal').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await proofShot(page, 'pad-many-tabs-keys');
});

test('scratch pad tabs: text typed as the connection drops saves by itself when it’s back', async ({ page, context }) => {
  test.skip(phone(page), 'one width is enough');
  await signIn(page);
  await openPad(page);
  await note(page).fill('Typed on the train');
  await context.setOffline(true);
  await expect(pad(page).getByRole('status')).toContainText('Not saved');
  await context.setOffline(false);
  await expect(pad(page).getByRole('status')).toHaveText('Saved');
  expect((await rows())[0].body).toBe('Typed on the train');
});

test('scratch pad tabs: leaving the app right after typing saves at once', async ({ page }) => {
  test.skip(!phone(page), 'one width is enough');
  await signIn(page);
  await openPad(page);
  const sent = page.waitForRequest((r) => r.url().includes('/scratch_tabs') && r.method() !== 'GET', { timeout: 400 });
  await note(page).fill('Typed on the way out');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await sent;
  await expect.poll(async () => (await rows())[0]?.body).toBe('Typed on the way out');
});

test('scratch pad tabs: going offline keeps focus in the pad, so Escape still closes it', async ({ page, context }) => {
  test.skip(phone(page), 'keyboard use is on a laptop');
  await signIn(page);
  await openPad(page);
  await pad(page).getByRole('button', { name: 'New tab' }).click();
  for (const inside of [
    pad(page).getByRole('button', { name: 'New tab' }),
    pad(page).getByRole('button', { name: 'Edit tab' }),
    pad(page).getByRole('textbox', { name: 'Tab name' }),
  ]) {
    if (!(await inside.isVisible())) await pad(page).getByRole('button', { name: 'Edit tab' }).click();
    await inside.focus();
    await context.setOffline(true);
    await expect(pad(page).getByRole('button', { name: 'New tab' })).toBeDisabled();
    await expect(pad(page).getByRole('textbox', { name: 'Tab name' })).toBeHidden();
    expect(await pad(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await context.setOffline(false);
    await expect(pad(page).getByRole('button', { name: 'New tab' })).toBeEnabled();
  }
  await page.keyboard.press('Escape');
  await expect(pad(page)).toBeHidden();
});

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('scratch pad tabs: the pencil stays at the end of a long tab, and the tab stays in view', async ({ page }) => {
    await signIn(page);
    await openPad(page);
    for (const name of ['Organic chemistry lab report', 'Apartment hunting in Mission Hill', 'Movie night ideas for the club']) {
      await pad(page).getByRole('button', { name: 'New tab' }).click();
      await pad(page).getByRole('button', { name: 'Edit tab' }).click();
      await pad(page).getByRole('textbox', { name: 'Tab name' }).fill(name);
      await pad(page).getByRole('button', { name: 'Edit tab' }).click();
    }
    await pad(page).getByRole('tab', { selected: true }).focus();
    for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowRight', 'End', 'ArrowLeft']) {
      await page.keyboard.press(key);
      await page.waitForTimeout(100);
      const gaps = await pad(page).evaluate((el) => {
        const tab = el.querySelector('[role="tab"][aria-selected="true"]')!.getBoundingClientRect();
        const pencil = el.querySelector('[aria-label="Edit tab"]')!.getBoundingClientRect();
        const strip = el.querySelector('[role="tablist"]')!.parentElement!.getBoundingClientRect();
        return { pencil: Math.abs(Math.round(tab.right - pencil.right)), left: Math.round(tab.left - strip.left) };
      });
      expect(gaps.pencil, key).toBe(0);
      expect(gaps.left, key).toBeGreaterThanOrEqual(0);
    }
  });
});

test('scratch pad: the line being typed stays in view', async ({ page }) => {
  const LINE = 28;
  await seedTabs({ name: 'Lecture', body: Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join('\n') });
  await signIn(page);
  await openPad(page);
  const press = (key: 'Enter' | 'z') =>
    phone(page) ? page.locator('.phone-keys').locator(key === 'Enter' ? '[data-k="add"]' : '[data-ch="z"]').tap() : page.keyboard.press(key);
  const caretLineShows = () => note(page).evaluate((el: HTMLTextAreaElement, LINE) => {
    const top = (el.value.slice(0, el.selectionStart).split('\n').length - 1) * LINE;
    return top >= el.scrollTop - 6 && top + LINE - 6 <= el.scrollTop + el.clientHeight;
  }, LINE);

  await test.step('at the end, line after line', async () => {
    for (let i = 0; i < 4; i++) {
      await press('Enter');
      await press('z');
      await expect.poll(caretLineShows).toBe(true);
    }
    await proofShot(page, 'pad-typing-in-view');
  });
  await test.step('in the middle, after scrolling away from it', async () => {
    for (const away of [0, 9999]) {
      await note(page).evaluate((el: HTMLTextAreaElement, away) => {
        const at = el.value.indexOf('Line 21');
        el.setSelectionRange(at, at);
        el.scrollTop = away;
      }, away);
      await press('Enter');
      await expect.poll(caretLineShows).toBe(true);
    }
  });
});

test('scratch pad: a long wrapped line stays in view at its caret', async ({ page }) => {
  test.skip(!phone(page), 'the notebook keyboard is for phones');
  await seedTabs({ name: 'Lecture', body: 'Photosynthesis turns light into sugar and oxygen. '.repeat(60).trim() });
  await signIn(page);
  await openPad(page);
  await page.locator('.phone-keys [data-ch="z"]').tap();
  await expect.poll(() => note(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThanOrEqual(1);
});

test('scratch pad tabs: hold a tab and drag it to a new place, and the order is kept', async ({ page }) => {
  await seedTabs({ name: 'Groceries', body: 'Milk', color: '#f09a92' }, { name: 'Lab', color: '#84b4dc' }, { name: 'Books', color: '#93c08a' });
  await signIn(page);
  await openPad(page);
  await tab(page, 'Groceries').click();
  await dragTab(page, 'Books', 'Groceries', {
    midway: async () => {
      expect(await heldTab(page)).toBe('lifted, closed, even corners');
      await proofShot(page, 'pad-drag-tab');
    },
  });
  await expect.poll(() => names(page)).toEqual(['Books', 'Groceries', 'Lab']);
  await expect(tab(page, 'Groceries')).toHaveAttribute('aria-selected', 'true');
  await expect(note(page)).toHaveValue('Milk');
  await proofShot(page, 'pad-dragged-tab');

  await dragTab(page, 'Groceries', 'Lab', {
    midway: async () => {
      expect(await heldTab(page)).toBe('joined to the page');
      await proofShot(page, 'pad-drag-open-tab');
    },
  });
  const settling = await pad(page).evaluate((el) => {
    const pencil = el.querySelector('[aria-label="Edit tab"]')!;
    const box = pencil.getBoundingClientRect();
    const moving = document.getAnimations().map((a) => (a instanceof CSSAnimation ? a.animationName : ''));
    return { pencilOnTop: pencil.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)), replayed: moving.includes('divider-forward') };
  });
  expect(settling).toEqual({ pencilOnTop: true, replayed: false });
  await expect.poll(() => names(page)).toEqual(['Books', 'Lab', 'Groceries']);
  await expect(tab(page, 'Groceries')).toHaveAttribute('aria-selected', 'true');
  await atRest(page);
  await expect(pad(page).locator('[data-held]')).toHaveCount(0);
  const right = async (part: ReturnType<typeof tab>) => part.evaluate((el) => el.getBoundingClientRect().right);
  expect(Math.abs((await right(pad(page).getByRole('button', { name: 'Edit tab' }))) - (await right(tab(page, 'Groceries'))))).toBeLessThanOrEqual(1);

  await expect(pad(page).getByRole('status')).toHaveText('Saved');
  await pad(page).getByRole('button', { name: 'New tab' }).click();
  await expect.poll(() => names(page)).toEqual(['Books', 'Lab', 'Groceries', 'Note 4']);
  await expect(pad(page).getByRole('status')).toHaveText('Saved');
  await page.reload();
  await openPad(page);
  expect(await names(page)).toEqual(['Books', 'Lab', 'Groceries', 'Note 4']);
});

test('scratch pad tabs: a tab dragged to the edge scrolls the rest into reach', async ({ page }) => {
  await seedTabs(...['Groceries', 'Lab report', 'Club ideas', 'Books', 'Apartment', 'Gifts', 'Summer', 'Recipes'].map((name) => ({ name })));
  await signIn(page);
  await openPad(page);
  await tab(page, 'Groceries').click();
  const strip = pad(page).locator('.divider-strip');
  await dragTab(page, 'Groceries', 'Club ideas', {
    toEdge: true,
    midway: () => expect.poll(() => strip.evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft)).toBeLessThanOrEqual(1),
  });
  await expect.poll(async () => (await names(page)).at(-1)).toBe('Groceries');
});

test('scratch pad tabs: the open tab dropped at the end is all in view', async ({ page }) => {
  test.skip(!phone(page), 'four tabs fit on a laptop');
  await seedTabs({ name: 'Groceries' }, { name: 'Lab report' }, { name: 'Club ideas' }, { name: 'Books' });
  await signIn(page);
  await openPad(page);
  await tab(page, 'Groceries').click();
  await dragTab(page, 'Groceries', 'Books');
  await expect.poll(async () => (await names(page)).at(-1)).toBe('Groceries');
  await atRest(page);
  await expect(tab(page, 'Groceries')).toBeInViewport({ ratio: 0.99 });
});

test('scratch pad tabs: a quick swipe scrolls the tabs, moves none, and leaves the calendar alone', async ({ page }) => {
  test.skip(!phone(page), 'swiping is on a phone');
  const all = ['Groceries', 'Lab report', 'Club ideas', 'Books', 'Apartment', 'Gifts'];
  await seedTabs(...all.map((name) => ({ name })));
  await signIn(page);
  const month = await page.locator('.cal-h1').textContent();
  await openPad(page);
  await dragTab(page, 'Club ideas', 'Groceries', { hold: 0 });
  await expect.poll(() => pad(page).locator('.divider-strip').evaluate((el) => el.scrollLeft)).toBeGreaterThan(60);
  expect(await names(page)).toEqual(all);
  expect(await page.locator('.cal-h1').textContent()).toBe(month);
});

test('scratch pad tabs: Shift and an arrow key moves the tab', async ({ page }) => {
  test.skip(phone(page), 'keyboard use is on a laptop');
  await seedTabs({ name: 'Groceries' }, { name: 'Lab' }, { name: 'Books' });
  await signIn(page);
  await openPad(page);
  await tab(page, 'Groceries').click();
  await tab(page, 'Groceries').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => names(page)).toEqual(['Lab', 'Groceries', 'Books']);
  await expect(tab(page, 'Groceries')).toBeFocused();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => names(page)).toEqual(['Lab', 'Books', 'Groceries']);
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => names(page)).toEqual(['Lab', 'Groceries', 'Books']);
});

test('scratch pad tabs: a drag is dropped when the tabs change under it', async ({ page }) => {
  await seedTabs({ name: 'Groceries' }, { name: 'Lab' }, { name: 'Books' }, { name: 'Gifts' });
  await signIn(page);
  await expect(page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true })).toBeEnabled();
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  await page.route('**/rest/v1/scratch_tabs*', async (r) => {
    if (r.request().method() === 'GET') await held;
    await r.fallback();
  });
  await openPad(page);
  await expect.poll(() => names(page)).toEqual(['Groceries', 'Lab', 'Books', 'Gifts']);
  await service.from('scratch_tabs').delete().eq('user_id', DEV_USER_ID).eq('name', 'Books');
  await dragTab(page, 'Groceries', 'Lab', {
    midway: async () => {
      answer();
      await expect(tab(page, 'Books')).toHaveCount(0);
    },
  });
  await atRest(page);
  expect(await names(page)).toEqual(['Groceries', 'Lab', 'Gifts']);
});

test('scratch pad: undo brings text back in a moved or restored tab, and leaves the tabs where they are', async ({ page }) => {
  await seedTabs({ name: 'Groceries', body: 'Milk\nEggs', color: '#f09a92' }, { name: 'Lab', body: 'Goggles', color: '#84b4dc' }, { name: 'Books', color: '#93c08a' });
  await signIn(page);
  await openPad(page);
  const undo = pad(page).getByRole('button', { name: 'Undo typing' });
  const redo = pad(page).getByRole('button', { name: 'Redo typing' });
  const moved = ['Lab', 'Groceries', 'Books'];
  const stored = async () => Object.fromEntries((await service.from('scratch_tabs').select('name, body').eq('user_id', DEV_USER_ID)).data!.map((t) => [t.name, t.body]));
  const deleteAll = async () => {
    await note(page).press('ControlOrMeta+a');
    if (phone(page)) await page.locator('.phone-keys [data-k="del"]').tap();
    else await note(page).press('Backspace');
    await expect(note(page)).toHaveValue('');
  };

  await test.step('delete the text, then drag the tab before it has saved', async () => {
    await tab(page, 'Groceries').click();
    await note(page).focus();
    await proofShot(page, 'pad-tabs-1-before');
    await deleteAll();
    await dragTab(page, 'Groceries', 'Lab');
    await expect.poll(() => names(page)).toEqual(moved);
    await atRest(page);
    await proofShot(page, 'pad-tabs-2-deleted-and-dragged');
  });

  await test.step('undo brings the text back where the tab is now', async () => {
    await undo.click();
    await expect(note(page)).toHaveValue('Milk\nEggs');
    expect(await names(page)).toEqual(moved);
    await expect(tab(page, 'Groceries')).toHaveAttribute('aria-selected', 'true');
    await expect(pad(page).getByRole('status')).toHaveText('Saved');
    await proofShot(page, 'pad-tabs-3-undone');
    expect(await stored()).toEqual({ Groceries: 'Milk\nEggs', Lab: 'Goggles', Books: '' });
  });

  await test.step('another tab has its own undo, and a drag is never undone', async () => {
    await tab(page, 'Lab').click();
    await expect(undo).toHaveAttribute('aria-disabled', 'true');
    await note(page).focus();
    await deleteAll();
    await dragTab(page, 'Books', 'Lab');
    await expect.poll(() => names(page)).toEqual(['Books', 'Lab', 'Groceries']);
    await undo.click();
    await expect(note(page)).toHaveValue('Goggles');
    await expect(undo).toHaveAttribute('aria-disabled', 'true');
    expect(await names(page)).toEqual(['Books', 'Lab', 'Groceries']);
  });

  await test.step('a deleted tab comes back with its place, its text and its undo', async () => {
    await tab(page, 'Lab').click();
    await pad(page).getByRole('button', { name: 'Edit tab' }).click();
    await pad(page).getByRole('button', { name: 'Delete tab' }).click();
    await expect.poll(() => names(page)).toEqual(['Books', 'Groceries']);
    await pad(page).getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => names(page)).toEqual(['Books', 'Lab', 'Groceries']);
    await expect(note(page)).toHaveValue('Goggles');
    await redo.click();
    await expect(note(page)).toHaveValue('');
    await undo.click();
    await expect(note(page)).toHaveValue('Goggles');
    await proofShot(page, 'pad-tabs-4-tab-restored');
  });

  await test.step('order and text are the same after a reload', async () => {
    await expect(pad(page).getByRole('status')).toHaveText('Saved');
    await page.reload();
    await openPad(page);
    await expect.poll(() => names(page)).toEqual(['Books', 'Lab', 'Groceries']);
    expect(await stored()).toEqual({ Groceries: 'Milk\nEggs', Lab: 'Goggles', Books: '' });
  });
});
