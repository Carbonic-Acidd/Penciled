import { expect, test, type Page } from '@playwright/test';
import { DEV_USER_ID, openAddSheet, proofShot, service, signIn, startClean, TITLE } from './helpers';

const series = async () =>
  (await service.from('events').select('title, repeat, weekdays, duration_minutes').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`).throwOnError()).data;
const say = async (page: Page, text: string) => {
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill(text);
  await page.getByLabel('Quick add').press('Enter');
};

test.beforeEach(startClean);
test.afterEach(startClean);

test('a repeating plan is one weekly event, the toast circles its days, and Undo removes every one', async ({ page }) => {
  await signIn(page);
  await page.goto('/?view=week');
  await say(page, `${TITLE} mwf 7am all semester`);
  const toast = page.locator('.toast', { hasText: TITLE });
  await toast.getByRole('button', { name: 'Undo' }).focus();
  await expect(toast.locator('.week-strip > .on')).toHaveText(['M', 'W', 'F']);
  await expect(toast.getByRole('button', { name: new RegExp(`^Added ${TITLE} every Monday, Wednesday, and Friday, 7–8am until `) })).toBeVisible();
  await expect(page.locator('[aria-live=polite]', { hasText: 'every Monday, Wednesday, and Friday, 7–8am until' })).not.toContainText('SMTWTFS');
  expect(await series()).toEqual([{ title: TITLE, repeat: 'weekly', weekdays: [1, 3, 5], duration_minutes: 60 }]);
  await proofShot(page, 'repeat-toast');
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(series).toEqual([]);
});

test('the toast fits all seven days, and tapping it opens the event', async ({ page }) => {
  await signIn(page);
  await say(page, `${TITLE} every day at 8am`);
  const toast = page.locator('.toast', { hasText: TITLE });
  await toast.getByRole('button', { name: 'Undo' }).focus();
  await expect(toast.locator('.week-strip > .on')).toHaveCount(7);
  await proofShot(page, 'repeat-every-day');
  const strip = (await toast.locator('.week-strip').boundingBox())!;
  const undo = (await toast.getByRole('button', { name: 'Undo' }).boundingBox())!;
  expect(strip.x + strip.width).toBeLessThanOrEqual(undo.x);
  await toast.locator('.week-strip').click();
  await expect(page.getByRole('dialog')).toContainText(TITLE);
});

test('every other week is refused, and nothing is added', async ({ page }) => {
  await signIn(page);
  await say(page, `${TITLE} every other tuesday 4pm`);
  await expect(page.getByRole('alert')).toHaveText('Penciled can only repeat things every week, so nothing was added.');
  await proofShot(page, 'repeat-refused');
  expect(await series()).toEqual([]);
});
