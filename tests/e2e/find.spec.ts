import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { copyId, DEV_USER_ID, MATH_ID, phone, proofShot, service, signIn } from './helpers';

const TZ = 'America/New_York';
const AHEAD = copyId('fd000000-0000-4000-8000-000000000001');
const DONE = copyId('fd000000-0000-4000-8000-000000000002');
const BULK = 'E2E find old lunch';
const dueOn = () => addDays(todayIn(TZ), 45);

const trigger = (page: Page) => page.getByRole('button', { name: 'Find', exact: true });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Find' });
const field = (page: Page) => sheet(page).getByRole('combobox', { name: 'Find' });
const results = (page: Page) => sheet(page).getByRole('option');
const inDark = (page: Page, dark: boolean) => page.evaluate((theme) => void (document.documentElement.dataset.theme = theme), dark ? 'dark' : 'light');

const savedKeys = (page: Page) => page.evaluate(() => new Promise<string[]>((resolve) => {
  const request = indexedDB.open('penciled');
  request.onsuccess = () => {
    const keys = request.result.transaction('entries').objectStore('entries').getAllKeys();
    keys.onsuccess = () => resolve(keys.result.map(String));
  };
}));

async function clean() {
  await service.from('coursework').delete().in('id', [AHEAD, DONE]);
  await service.from('events').delete().eq('user_id', DEV_USER_ID).eq('title', BULK);
  await service.from('profiles').update({ hidden_types: [] }).eq('user_id', DEV_USER_ID);
}

async function openFind(page: Page) {
  await trigger(page).click();
  await expect(field(page)).toBeFocused();
}

test.beforeEach(async () => {
  await clean();
  const work = { user_id: DEV_USER_ID, class_id: MATH_ID, kind: 'assignment' };
  const { error } = await service.from('coursework').insert([
    { ...work, id: AHEAD, title: 'Problem set 9: eigenvalues', due_at: zonedToUtc(dueOn(), '23:59', TZ).toISOString(), details: 'Pick a café, any café', is_completed: false },
    { ...work, id: DONE, title: 'Problem set 1', due_at: zonedToUtc(addDays(todayIn(TZ), -400), '23:59', TZ).toISOString(), details: null, is_completed: true },
  ]);
  expect(error).toBeNull();
});
test.afterEach(clean);

test('find: coursework more than a month away opens on its day', async ({ page }) => {
  await signIn(page);
  await openFind(page);
  await expect(results(page)).toHaveCount(0);
  await proofShot(page, 'find-empty');
  await field(page).fill('pr');
  await expect(results(page).filter({ hasText: 'Problem set 1' })).toHaveClass(/done/);
  await proofShot(page, 'find-results');
  await inDark(page, true);
  await proofShot(page, 'find-results-dark');
  await inDark(page, false);
  await field(page).fill('LINEAR cafe');
  await expect(results(page)).toHaveCount(1);
  await expect(sheet(page).getByRole('status')).toHaveText('1 result');
  await results(page).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`date=${dueOn()}&open=coursework:${AHEAD}$`));
  const item = page.getByRole('dialog', { name: 'Problem set 9: eigenvalues' });
  await expect(item).toContainText('11:59pm');
  await proofShot(page, 'find-opened');
  await item.press('Escape');
  await expect(item).toHaveCount(0);
  await expect(trigger(page)).toBeFocused();
});

test('find: an item whose type is hidden on the calendar still opens', async ({ page }) => {
  await service.from('profiles').update({ hidden_types: ['assignment'] }).eq('user_id', DEV_USER_ID);
  await signIn(page);
  await expect(page.locator('.hidden-note')).toBeVisible();
  await openFind(page);
  await field(page).fill('eigen');
  await results(page).click();
  const item = page.getByRole('dialog', { name: 'Problem set 9: eigenvalues' });
  await expect(item).toBeVisible();
  await item.press('Escape');
  await expect(item).toHaveCount(0);
  await expect(page.locator(`[data-item-id="${AHEAD}"]`)).toHaveCount(0);
});

test('find: a weekly event shows once and a class goes to its page', async ({ page }) => {
  await signIn(page);
  await openFind(page);
  await field(page).fill('barkada');
  await expect(results(page)).toHaveCount(1);
  await expect(results(page)).toContainText('Next ');
  await field(page).fill('algebra');
  await proofShot(page, 'find-class');
  await results(page).filter({ hasText: 'Richards 300' }).click();
  await expect(page).toHaveURL(new RegExp(`/classes/${MATH_ID}$`));
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Linear Algebra');
});

test('find: says when nothing matches, and never finds another user’s event', async ({ page }) => {
  await signIn(page);
  await openFind(page);
  await field(page).fill('Generate club');
  await expect(results(page)).toHaveCount(3);
  await field(page).fill('Other user private event');
  await expect(sheet(page).getByRole('status')).toHaveText('Nothing matches “Other user private event”.');
  await expect(results(page)).toHaveCount(0);
  await field(page).fill('chemistry');
  await expect(sheet(page).getByRole('status')).toHaveText('Nothing matches “chemistry”.');
  await proofShot(page, 'find-nothing');
  await inDark(page, true);
  await proofShot(page, 'find-nothing-dark');
  await field(page).press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(trigger(page)).toBeFocused();
});

test('find: a typo finds the closest match and says it guessed', async ({ page }) => {
  await signIn(page);
  await openFind(page);
  await field(page).fill('eigenvlaues');
  await expect(results(page)).toHaveCount(1);
  await expect(results(page)).toContainText('Problem set 9');
  await expect(sheet(page).getByRole('status')).toHaveText('Showing “eigenvalues”. 1 result.');
  await proofShot(page, 'find-typo');
  await field(page).fill('problemset');
  await expect(results(page)).toHaveCount(2);
  await field(page).fill('barkda');
  await expect(results(page)).toHaveCount(1);
  await expect(results(page)).toContainText('Barkada');
  await field(page).fill('eigen');
  await expect(sheet(page).getByRole('status')).toHaveText('1 result');
});

test('find: a wrong number is never guessed', async ({ page }) => {
  await signIn(page);
  await openFind(page);
  await field(page).fill('problme set 9');
  await expect(results(page)).toContainText('Problem set 9');
  await field(page).fill('problme set 8');
  await expect(results(page)).toHaveCount(0);
  await expect(sheet(page).getByRole('status')).toHaveText('Nothing matches “problme set 8”.');
});

test('find: / opens it on a laptop, arrows choose and Enter opens', async ({ page }) => {
  test.skip(phone(page), 'the shortcut is for laptops');
  await signIn(page);
  await page.goto(`/?view=week&date=${todayIn(TZ)}`);
  await expect(page.locator('.hg')).toBeVisible();
  await page.keyboard.press('/');
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('');
  await page.keyboard.type('problem/');
  await expect(field(page)).toHaveValue('problem/');
  await expect(sheet(page)).toHaveCount(1);
  await page.keyboard.press('Backspace');
  await expect(results(page)).toHaveCount(2);
  const chosen = sheet(page).getByRole('option', { selected: true });
  await expect(chosen).toContainText('Problem set 9');
  await page.keyboard.press('ArrowDown');
  await expect(chosen).toContainText('Problem set 1');
  await expect(field(page)).toHaveAttribute('aria-activedescendant', (await chosen.getAttribute('id'))!);
  await page.keyboard.press('ArrowDown');
  await expect(chosen).toContainText('Problem set 1');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Problem set 9: eigenvalues' })).toBeVisible();
  await expect(page).toHaveURL(/view=week/);
  await page.keyboard.press('/');
  await expect(sheet(page)).toHaveCount(0);
});

test('find: / works from the moment the calendar is drawn', async ({ page }) => {
  test.skip(phone(page), 'the shortcut is for laptops');
  await signIn(page);
  await page.addInitScript(() => {
    const drawn = new MutationObserver(() => {
      if (!document.querySelector('.month')) return;
      drawn.disconnect();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
    });
    drawn.observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(field(page)).toBeFocused();
});

test('find: results stay above the notebook keyboard', async ({ page }) => {
  test.skip(!phone(page), 'the notebook keyboard is for phones');
  await signIn(page);
  await trigger(page).tap();
  await expect(field(page)).toBeFocused();
  const keys = page.locator('.sketch-keys');
  await expect(keys).toBeVisible();
  await expect(field(page)).toHaveAttribute('inputmode', 'none');
  for (const ch of 'pro') await keys.locator(`[data-ch="${ch}"]`).tap();
  await expect(field(page)).toHaveValue('pro');
  await expect(results(page)).toHaveCount(2);
  await expect.poll(async () => {
    const top = (await keys.boundingBox())!.y;
    const boxes = await Promise.all([field(page), results(page).first(), results(page).last()].map((l) => l.boundingBox()));
    return boxes.every((b) => b!.y > 0 && b!.y + b!.height <= top);
  }).toBe(true);
  await results(page).first().tap();
  await expect(page.getByRole('dialog', { name: 'Problem set 9: eigenvalues' })).toBeVisible();
  await expect(keys).toHaveCount(0);
});

test('find: looks past the first 1000 rows and says when it shows only some', async ({ page }) => {
  const rows = Array.from({ length: 1005 }, (_, i) => ({ user_id: DEV_USER_ID, title: BULK, starts_at: new Date(Date.UTC(2019, 0, 1 + i, 17)).toISOString() }));
  expect((await service.from('events').insert(rows)).error).toBeNull();
  await signIn(page);
  await openFind(page);
  await field(page).fill('old lunch');
  await expect(sheet(page).getByRole('status')).toHaveText('First 50 of 1005. Type more to narrow it down.');
  await expect(results(page)).toHaveCount(50);
  await proofShot(page, 'find-many');
});

test('find: works offline from the saved copy, and says so when there is none', async ({ page, context }) => {
  await signIn(page);
  await context.setOffline(true);
  await openFind(page);
  await expect(sheet(page).getByRole('status')).toContainText('You’re offline');
  await field(page).press('Escape');
  await context.setOffline(false);
  await openFind(page);
  await field(page).fill('eigen');
  await expect(results(page)).toHaveCount(1);
  await expect.poll(() => savedKeys(page)).toContain('find');
  await field(page).press('Escape');
  await context.setOffline(true);
  await openFind(page);
  await field(page).fill('eigen');
  await expect(results(page)).toHaveCount(1);
});
