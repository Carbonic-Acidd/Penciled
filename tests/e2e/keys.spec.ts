import { expect, test, type Page } from '@playwright/test';
import { atRest, phone, proofShot, signIn, startClean, TITLE } from './helpers';

test.beforeEach(startClean);

const caps = (page: Page) => page.locator('.key-cap');
const keysButton = (page: Page) => page.getByRole('button', { name: 'Keys' });
const shown = (page: Page) => page.locator('[aria-keyshortcuts]').evaluateAll((els) => {
  const capped = new Set([...document.querySelectorAll('.key-cap')].map((cap) => cap.getAttribute('data-key')));
  return els.map((el) => el.getAttribute('aria-keyshortcuts')!).filter((key) => capped.has(key)).sort();
});

const attached = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.key-cap')].map((cap) => {
  const control = [...document.querySelectorAll<HTMLElement>('[aria-keyshortcuts]')].filter((el) => el.getAttribute('aria-keyshortcuts') === cap.dataset.key).at(-1)!;
  const [c, b] = [cap.getBoundingClientRect(), control.getBoundingClientRect()];
  const touches = c.right > b.left - 4 && c.left < b.right + 4 && c.bottom > b.top - 4 && c.top < b.bottom + 4;
  const inside = c.left >= 0 && c.top >= 0 && c.right <= innerWidth && c.bottom <= innerHeight;
  const words = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
  let covers = false;
  while (words.nextNode()) {
    if (words.currentNode.parentElement!.closest('kbd')) continue;
    const range = document.createRange();
    range.selectNodeContents(words.currentNode);
    const size = parseFloat(getComputedStyle(words.currentNode.parentElement!).fontSize);
    const w = range.getBoundingClientRect();
    const top = w.top + (w.height - size) / 2;
    if (c.right > w.left && c.left < w.right && c.bottom > top && c.top < top + size) covers = true;
  }
  return { key: cap.dataset.key, touches, inside, covers };
}));

async function expectAttached(page: Page, keys: string[]) {
  await expect.poll(() => shown(page)).toEqual([...keys].sort());
  await atRest(page);
  expect(await attached(page)).toEqual(expect.arrayContaining(keys.map((key) => ({ key, touches: true, inside: true, covers: false }))));
}

test('? draws each key on its control, and every key shown does its job', async ({ page }) => {
  test.skip(phone(page), 'laptop keys');
  await signIn(page);
  const layout = () => page.locator('[aria-keyshortcuts], .cal-h1, .month').evaluateAll((els) => els.map((el) => JSON.stringify(el.getBoundingClientRect())));
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
  await atRest(page);
  const before = await layout();
  await page.keyboard.press('?');
  await expectAttached(page, ['/', '?', 'ArrowLeft', 'ArrowRight', 'D', 'M', 'N', 'W']);
  expect(await layout()).toEqual(before);
  await expect(keysButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('body > .sr-only[aria-live]')).toHaveText('Keys: N, Add anything. question mark, Keys. M, Month. W, Week. D, Day. left arrow, Previous. right arrow, Next. slash, Find. Escape hides them.');
  await proofShot(page, 'keys-month');

  await page.keyboard.press('ArrowRight');
  await expectAttached(page, ['/', '?', 'ArrowLeft', 'ArrowRight', 'D', 'M', 'N', 'T', 'W']);
  await proofShot(page, 'keys-today');
  await page.keyboard.press('t');
  await expect(page.getByText(/^Today is/)).toBeAttached();
  await expect.poll(() => shown(page)).not.toContain('T');
  await page.keyboard.press('w');
  await expect(page).toHaveURL(/view=week/);
  await page.keyboard.press('d');
  await expect(page).toHaveURL(/view=day/);
  await page.keyboard.press('ArrowLeft');
  await expectAttached(page, ['/', '?', 'ArrowLeft', 'ArrowRight', 'D', 'M', 'N', 'T', 'W']);
  await proofShot(page, 'keys-day');
  await page.keyboard.press('t');
  await page.keyboard.press('m');
  await expect(page).toHaveURL(/view=month/);

  await page.setViewportSize({ width: 800, height: 700 });
  await page.keyboard.press('ArrowRight');
  await expectAttached(page, ['/', '?', 'ArrowLeft', 'ArrowRight', 'D', 'M', 'N', 'T', 'W']);
  await proofShot(page, 'keys-narrow');

  await page.keyboard.press('/');
  await expect(page.getByRole('dialog', { name: 'Find' })).toBeVisible();
  await expect(caps(page)).toHaveCount(0);
  await page.keyboard.type('?');
  await expect(page.getByRole('combobox', { name: 'Find' })).toHaveValue('?');
  await page.keyboard.press('Escape');
  await expect(caps(page)).toHaveCount(0);
  await page.keyboard.press('?');
  await expect(caps(page).first()).toBeVisible();
  await page.keyboard.press('n');
  await expect(page.getByLabel('Quick add')).toBeFocused();
  await expect(caps(page)).toHaveCount(0);
});

test('Escape, ? again or a click hides the keys, and a click still lands', async ({ page }) => {
  test.skip(phone(page), 'laptop keys');
  await signIn(page);
  await keysButton(page).click();
  await expect(caps(page).first()).toBeVisible();
  await keysButton(page).click();
  await expect(caps(page)).toHaveCount(0);
  await page.keyboard.press('?');
  await expect(caps(page).first()).toBeVisible();
  await page.keyboard.press('?');
  await expect(caps(page)).toHaveCount(0);
  await expect(page.locator('body > .sr-only[aria-live]')).toHaveText('Keys hidden.');
  await page.keyboard.press('?');
  await expect(page.locator('body > .sr-only[aria-live]')).toHaveText(/^Keys: /);
  await page.keyboard.press('Escape');
  await expect(caps(page)).toHaveCount(0);
  await expect(page.locator('body > .sr-only[aria-live]')).toHaveText('Keys hidden.');
  await page.keyboard.press('Control+?');
  await expect(caps(page)).toHaveCount(0);
  await page.keyboard.press('?');
  await expect(caps(page).first()).toBeVisible();
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page).toHaveURL(/view=week/);
  await expect(caps(page)).toHaveCount(0);
  await expect(keysButton(page)).toHaveAttribute('aria-pressed', 'false');

  await page.getByRole('button', { name: 'Show or hide types' }).click();
  await page.keyboard.press('?');
  await expect(page.locator('.menu-panel')).toBeVisible();
  await expect(caps(page)).toHaveCount(0);
  const heard = page.locator('body > .sr-only[aria-live]');
  await heard.evaluate((el) => (el.textContent = ''));
  await keysButton(page).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await expect(caps(page)).toHaveCount(0);
  await expect(heard).toHaveText('');
});

test('with reduced motion the keys are just there', async ({ page }) => {
  test.skip(phone(page), 'laptop keys');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page);
  await page.keyboard.press('?');
  await expect(caps(page).first()).toBeVisible();
  expect(await caps(page).evaluateAll((els) => els.flatMap((el) => el.getAnimations()).length)).toBe(0);
});

test('other pages show only the keys that work there', async ({ page }) => {
  test.skip(phone(page), 'laptop keys');
  await signIn(page);
  for (const path of ['/classes', '/review', '/settings', '/events/new']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await keysButton(page).click();
    await expectAttached(page, ['?', 'N']);
    await expect(caps(page), path).toHaveCount(2);
    await proofShot(page, `keys${path.replaceAll('/', '-')}`);
    await page.keyboard.press('n');
    await expect(page.getByLabel('Quick add')).toBeFocused();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  const title = page.getByLabel('Title');
  await title.fill('Why');
  await title.press('?');
  await expect(title).toHaveValue('Why?');
  await expect(caps(page)).toHaveCount(0);
});

test('an Undo on screen shows its key', async ({ page }) => {
  test.skip(phone(page), 'laptop keys');
  await signIn(page);
  await page.keyboard.press('n');
  await page.getByLabel('Quick add').fill(`${TITLE} tomorrow 7pm`);
  await page.getByLabel('Quick add').press('Enter');
  const undo = page.locator('.toast-action');
  await expect(undo).toBeVisible();
  await undo.hover();
  await page.keyboard.press('?');
  await expect.poll(() => shown(page)).toContain('Control+Z');
  await atRest(page);
  expect(await attached(page)).toContainEqual({ key: 'Control+Z', touches: true, inside: true, covers: false });
  await proofShot(page, 'keys-undo');
  await page.keyboard.press('Control+z');
  await expect(undo).toHaveCount(0);
  await expect.poll(() => shown(page)).not.toContain('Control+Z');
  await startClean();
});

test('phones have no keys to show', async ({ page }) => {
  test.skip(!phone(page), 'phone layout');
  await signIn(page);
  await expect(page.getByRole('button', { name: 'Keys' })).toHaveCount(0);
  await page.keyboard.press('?');
  await expect(caps(page)).toHaveCount(0);
});
