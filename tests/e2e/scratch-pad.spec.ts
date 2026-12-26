import { expect, test, type Page } from '@playwright/test';
import { clearPadTabs, DEV_USER_ID, phone, proofShot, pullSheet, service, signIn, swipeAcross } from './helpers';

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

test.beforeEach(clearPadTabs);
test.afterEach(clearPadTabs);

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

test('scratch pad tabs: swiping to another note puts the keys away on an iPhone too, where a removed field never says it lost focus', async ({ page }) => {
  test.skip(!phone(page), 'the notebook keyboard is for phones');
  await page.addInitScript(() => {
    const removeChild = Node.prototype.removeChild;
    const hush = (e: Event) => e.stopImmediatePropagation();
    Node.prototype.removeChild = function <T extends Node>(child: T): T {
      for (const type of ['blur', 'focusout']) window.addEventListener(type, hush, true);
      try {
        return removeChild.call(this, child) as T;
      } finally {
        for (const type of ['blur', 'focusout']) window.removeEventListener(type, hush, true);
      }
    };
  });
  await seedTabs({ name: 'Groceries', body: 'Milk' }, { name: 'Lab', body: 'Goggles' });
  await signIn(page);
  await openPad(page);
  await note(page).tap();
  await expect(page.locator('.phone-keys')).toBeVisible();
  await swipeAcross(page, note(page), -0.6);
  await expect(note(page)).toHaveValue('Goggles');
  await expect(page.locator('.phone-keys')).toHaveCount(0);
  await note(page).tap();
  await page.locator('.phone-keys [data-ch="s"]').tap();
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
  await expect(pad(page).getByRole('button', { name: 'Undo' })).toBeFocused();
  await expect.poll(rows).toEqual([{ name: 'Lab', color: null, body: '' }]);
  await proofShot(page, 'pad-deleted');
  await pad(page).getByRole('button', { name: 'Undo' }).click();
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
