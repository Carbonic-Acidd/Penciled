import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { copyId, DEV_USER_ID, MATH_ID, phone, proofShot, service, signIn } from './helpers';

const TZ = 'America/New_York';
const AHEAD = copyId('fd000000-0000-4000-8000-000000000001');
const DONE = copyId('fd000000-0000-4000-8000-000000000002');
const BULK = 'E2E find old lunch';
const dueOn = () => addDays(todayIn(TZ), 45);
const busyOn = () => addDays(todayIn(TZ), 300);
const findSunday = () => addDays(todayIn(TZ), (7 - weekdayOf(todayIn(TZ))) % 7);
const typed = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}/${date.slice(0, 4)}`;

async function fillBusyDay() {
  const at = (days: number, time: string) => zonedToUtc(addDays(busyOn(), days), time, TZ).toISOString();
  const event = { user_id: DEV_USER_ID, duration_minutes: 60, color: '#2563eb', is_completed: false };
  const { error } = await service.from('events').insert([
    { ...event, title: 'E2E find trip to see the whole family before finals start', starts_at: at(-1, '00:00'), duration_minutes: 4320 },
    { ...event, title: 'E2E find dentist', starts_at: at(0, '09:50') },
    { ...event, title: 'E2E find lunch', starts_at: at(0, '12:30'), is_completed: true },
  ]);
  expect(error).toBeNull();
}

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
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', 'E2E find%');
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
  await page.evaluate((owner) => new Promise<void>((resolve) => {
    const request = indexedDB.open('penciled');
    request.onsuccess = () => {
      const write = request.result.transaction('entries', 'readwrite');
      write.objectStore('entries').put({ key: 'find', owner, data: { classes: [] }, at: 1, usedAt: 1 });
      write.oncomplete = () => resolve();
    };
  }), DEV_USER_ID);
  await page.reload();
  await expect(page.locator('.month')).toBeVisible();
  await context.setOffline(true);
  await openFind(page);
  await expect(sheet(page).getByRole('status')).toContainText('You’re offline');
  await field(page).press('Escape');
  await context.setOffline(false);
  await openFind(page);
  await field(page).fill('eigen');
  await expect(results(page)).toHaveCount(1);
  await expect.poll(() => savedKeys(page)).toContain('find:days');
  await expect.poll(() => savedKeys(page)).not.toContain('find');
  await field(page).press('Escape');
  await context.setOffline(true);
  await openFind(page);
  await field(page).fill('eigen');
  await expect(results(page)).toHaveCount(1);
});

test('find: a typed day lists what is on it, and opens an item or the day', async ({ page }) => {
  await fillBusyDay();
  await signIn(page);
  await openFind(page);
  await field(page).fill(typed(busyOn()));
  const heading = results(page).first();
  await expect(heading.locator('.when')).toContainText(String(Number(busyOn().slice(8))));
  for (const title of ['E2E find trip', 'E2E find dentist', 'E2E find lunch']) await expect(results(page).filter({ hasText: title })).toHaveCount(1);
  await expect(results(page).filter({ hasText: 'E2E find lunch' })).toHaveClass(/done/);
  await expect(results(page).filter({ hasText: 'E2E find dentist' })).toContainText('9:50am');
  await expect(sheet(page).getByRole('status')).toHaveText(`${await results(page).count()} results`);
  await results(page).filter({ hasText: 'E2E find dentist' }).click();
  await expect(page).toHaveURL(new RegExp(`date=${busyOn()}&open=event:`));
  const item = page.getByRole('dialog', { name: 'E2E find dentist' });
  await expect(item).toBeVisible();
  await item.press('Escape');
  await expect(item).toHaveCount(0);
  await openFind(page);
  await field(page).fill(typed(busyOn()));
  await heading.click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`view=day&date=${busyOn()}$`));
});

test('find: what is on the typed day is not listed again as a match', async ({ page }) => {
  const sunday = findSunday();
  expect((await service.from('events').insert({ user_id: DEV_USER_ID, title: 'E2E find sunday brunch', starts_at: zonedToUtc(sunday, '11:00', TZ).toISOString() })).error).toBeNull();
  await signIn(page);
  await openFind(page);
  await field(page).fill('sunday');
  await expect(results(page).filter({ hasText: 'E2E find sunday brunch' })).toHaveCount(1);
});

test('find: a day with nothing says so, apart from what the words match', async ({ page }) => {
  const title = 'E2E find jan 2 2019 recap';
  expect((await service.from('events').insert({ user_id: DEV_USER_ID, title, starts_at: new Date().toISOString() })).error).toBeNull();
  await signIn(page);
  await openFind(page);
  await field(page).fill('jan 2 2019');
  await expect(results(page)).toHaveCount(2);
  await expect(results(page).first()).toContainText('Nothing planned');
  await expect(sheet(page).getByText('Other matches')).toBeVisible();
  await expect(sheet(page).getByRole('status')).toHaveText('2 results');
  await proofShot(page, 'find-nothing-planned');
  await results(page).first().click();
  await expect(page).toHaveURL(/view=day&date=2019-01-02$/);
});

test('find: words that are not a day search as before, and a month leads its matches', async ({ page }) => {
  expect((await service.from('events').insert({ user_id: DEV_USER_ID, title: 'E2E find friday lunch', starts_at: new Date().toISOString() })).error).toBeNull();
  await signIn(page);
  await openFind(page);
  await field(page).fill('friday lunch');
  await expect(results(page)).toHaveCount(1);
  await expect(results(page)).toContainText('E2E find friday lunch');
  await field(page).fill('mar');
  await expect(results(page).first()).toContainText(/^March \d{4}$/);
  await expect(results(page).filter({ hasText: 'Marino' }).first()).toBeVisible();
  await proofShot(page, 'find-month');
  await results(page).first().click();
  await expect(page).toHaveURL(/view=month&date=\d{4}-03-01$/);
});

test('find: Enter opens a typed day on a laptop, arrows move past it', async ({ page }) => {
  test.skip(phone(page), 'the keyboard is for laptops');
  await fillBusyDay();
  await signIn(page);
  await page.keyboard.press('/');
  await page.keyboard.type(typed(busyOn()));
  const chosen = sheet(page).getByRole('option', { selected: true });
  await expect(chosen.locator('.when')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(chosen).toContainText('E2E find trip');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`view=day&date=${busyOn()}$`));
});
