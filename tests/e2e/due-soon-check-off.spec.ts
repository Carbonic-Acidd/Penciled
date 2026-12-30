import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { cleanWork, CS_ID, DEV_USER_ID, NY, phone, proofShot, service, signIn, startClean, swipeAcross, WORK } from './helpers';

const FIRST = `${WORK} reading`;
const SECOND = `${WORK} lab`;
const due = (page: Page) => page.getByRole('region', { name: 'Due soon' });
const row = (page: Page, title: string) => due(page).getByRole('listitem').filter({ hasText: title });
const undo = (page: Page, title: string) => row(page, title).getByRole('button', { name: 'Undo' });
const isDone = async (title: string) => (await service.from('coursework').select('is_completed').eq('user_id', DEV_USER_ID).eq('title', title).single()).data!.is_completed;

async function checkOff(page: Page, title: string) {
  if (phone(page)) return swipeAcross(page, row(page, title), 0.5);
  await row(page, title).hover();
  await row(page, title).getByRole('button', { name: 'Mark done' }).click();
}
const lookAway = (page: Page) => page.mouse.move(700, 10);

test.beforeEach(async ({ page }) => {
  await startClean();
  await cleanWork();
  const due_at = zonedToUtc(addDays(todayIn(NY), 1), '23:59', NY).toISOString();
  await service.from('coursework').insert([FIRST, SECOND].map((title) => ({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'assignment' as const, title, due_at }))).throwOnError();
  await signIn(page);
  await expect(row(page, FIRST)).toBeVisible();
});
test.afterEach(async () => {
  await cleanWork();
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
});

test('Due soon: checking off a row crosses it out with Undo in its place, then the list closes up', async ({ page }) => {
  const height = (await row(page, FIRST).boundingBox())!.height;
  if (!phone(page)) {
    await row(page, FIRST).hover();
    await proofShot(page, 'due-1-hover');
  }
  await checkOff(page, FIRST);
  await expect(undo(page, FIRST)).toBeVisible();
  await lookAway(page);
  await expect(row(page, FIRST)).toHaveClass(/done/);
  expect((await row(page, FIRST).boundingBox())!.height).toBe(height);
  await expect.poll(() => isDone(FIRST)).toBe(true);
  await expect(page.locator('.toast', { hasText: FIRST })).toHaveCount(0);
  await proofShot(page, 'due-2-crossed-out');

  await checkOff(page, SECOND);
  await expect(undo(page, SECOND)).toBeVisible();
  await expect(undo(page, FIRST)).toBeVisible();
  await lookAway(page);
  await expect(row(page, FIRST)).toHaveCount(0, { timeout: 8000 });
  await expect(row(page, SECOND)).toHaveCount(0, { timeout: 8000 });
  expect(await isDone(SECOND)).toBe(true);
});

test('Due soon: Undo puts a row back for good, and it can be checked off again', async ({ page }) => {
  await checkOff(page, FIRST);
  await undo(page, FIRST).click();
  await expect(row(page, FIRST)).not.toHaveClass(/done/);
  await lookAway(page);
  await expect.poll(() => isDone(FIRST)).toBe(false);
  await page.waitForTimeout(5500);
  await expect(row(page, FIRST)).toBeVisible();
  await checkOff(page, FIRST);
  await expect(undo(page, FIRST)).toBeVisible();
  await expect.poll(() => isDone(FIRST)).toBe(true);
});

test('Due soon: a check that can’t be saved comes back and says so', async ({ page }) => {
  await page.route('**/rest/v1/coursework?id=*', (r) => (r.request().method() === 'PATCH' ? r.fulfill({ status: 500, json: { message: 'no' } }) : r.continue()));
  await checkOff(page, FIRST);
  await expect(page.locator('.toast', { hasText: `Couldn’t mark ${FIRST} done` })).toBeVisible();
  await expect(undo(page, FIRST)).toHaveCount(0);
  await expect(row(page, FIRST)).not.toHaveClass(/done/);
});

test('Due soon: the keyboard checks off a row, keeps its place and waits while Undo has focus', async ({ page }) => {
  test.skip(phone(page), 'Phones have no keyboard to tab with.');
  await row(page, FIRST).getByRole('button', { name: new RegExp(FIRST) }).focus();
  await page.keyboard.press('Tab');
  const check = row(page, FIRST).getByRole('button', { name: 'Mark done' });
  await expect(check).toBeFocused();
  await expect(check).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(undo(page, FIRST)).toBeFocused();
  await page.waitForTimeout(5500);
  await expect(undo(page, FIRST)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(() => isDone(FIRST)).toBe(false);
  await expect(check).toBeFocused();
});

test('Due soon: a double click on the check marks it done once', async ({ page }) => {
  test.skip(phone(page), 'The check button is for a pointer.');
  await row(page, FIRST).hover();
  await row(page, FIRST).getByRole('button', { name: 'Mark done' }).dblclick();
  await expect(undo(page, FIRST)).toBeVisible();
  await expect.poll(() => isDone(FIRST)).toBe(true);
});

test('Due soon: a finger on the list keeps Undo from running out, and a swipe back still lands', async ({ page }) => {
  test.skip(!phone(page), 'Touch is for phones.');
  await checkOff(page, FIRST);
  await expect(undo(page, FIRST)).toBeVisible();
  await swipeAcross(page, row(page, FIRST), 0.5, () => page.waitForTimeout(5500));
  await expect(row(page, FIRST)).not.toHaveClass(/done/);
  await expect.poll(() => isDone(FIRST)).toBe(false);
});

test('Due soon: a row marked not done elsewhere stops waiting, so the next mark there clears it at once', async ({ page }) => {
  await checkOff(page, FIRST);
  await expect(undo(page, FIRST)).toBeVisible();
  await expect.poll(() => isDone(FIRST)).toBe(true);
  const mark = async (name: string) => {
    await row(page, FIRST).getByRole('button', { name: new RegExp(FIRST) }).click();
    await page.getByRole('dialog').getByRole('button', { name }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await mark('Mark not done');
  await expect(row(page, FIRST)).not.toHaveClass(/done/);
  await mark('Mark done');
  await expect(row(page, FIRST)).toHaveCount(0, { timeout: 1500 });
});

test('Due soon: a failure is still told after leaving the page, but not for a mark already undone', async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  await page.route('**/rest/v1/coursework?id=*', async (r) => {
    if (r.request().method() !== 'PATCH') return r.fallback();
    await held;
    return r.request().postData()?.includes('true') ? r.fulfill({ status: 500, json: { message: 'no' } }) : r.fallback();
  });
  await checkOff(page, FIRST);
  await undo(page, FIRST).click();
  await checkOff(page, SECOND);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Classes' }).click();
  answer();
  await expect(page.locator('.toast')).toContainText(`Couldn’t mark ${SECOND} done`);
  await expect(page.locator('.toast', { hasText: FIRST })).toHaveCount(0);
});

test('Due soon: checking off works in dark theme with reduced motion', async ({ page }) => {
  await service.from('profiles').update({ theme: 'dark' }).eq('user_id', DEV_USER_ID);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await checkOff(page, FIRST);
  await expect(undo(page, FIRST)).toBeVisible();
  await proofShot(page, 'due-3-dark');
  await lookAway(page);
  await expect(row(page, FIRST)).toHaveCount(0, { timeout: 8000 });
});
