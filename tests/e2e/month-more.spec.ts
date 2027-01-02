import { expect, test } from '@playwright/test';
import { todayIn, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, NY, phone, proofShot, service, signIn } from './helpers';

const day = `${todayIn(NY).slice(0, 7)}-15`;
const TITLE = 'E2E busy day';
const clean = () => service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`).throwOnError();

test.beforeEach(async ({ page }) => {
  await clean();
  await service.from('events').insert([8, 9, 10, 11, 12, 13].map((hour) => ({ user_id: DEV_USER_ID, title: `${TITLE} ${hour}`, starts_at: zonedToUtc(day, `${String(hour).padStart(2, '0')}:00`, NY).toISOString(), duration_minutes: 30, repeat: 'once', weekdays: [] }))).throwOnError();
  await signIn(page);
});
test.afterEach(clean);

test('+N more shows the whole day inside the month', async ({ page }) => {
  test.skip(phone(page));
  const more = page.getByRole('button', { name: new RegExp(`more on \\w+, \\w+ ${Number(day.slice(8))}$`) });
  const note = page.getByRole('dialog');
  const row = (hour: number) => note.getByRole('button', { name: new RegExp(`^${TITLE} ${hour},`) });

  await more.click();
  await expect(page).not.toHaveURL(/view=day/);
  await expect(note.locator('.chip').filter({ hasText: TITLE })).toHaveCount(6);
  await expect(row(8)).toContainText('8am');
  await proofShot(page, 'busy-day-open');

  await row(9).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Mark done' }).click();
  await expect(row(9)).toHaveClass(/\bdone\b/);
  await expect(row(9)).toBeFocused();

  await row(10).click({ button: 'right' });
  await page.keyboard.press('Escape');
  await expect(note).toBeVisible();

  await row(10).click();
  const sheet = page.locator('.modal');
  await expect(sheet).toContainText(`${TITLE} 10`);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(note).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(note).toBeHidden();
  await expect(more).toBeFocused();

  await more.click();
  await page.locator('h1').click();
  await expect(note).toBeHidden();
  await expect(more).toBeFocused();

  await more.click();
  await note.getByRole('button', { name: 'Close' }).click();
  await expect(note).toBeHidden();

  await more.click();
  await page.keyboard.press('ArrowRight');
  await expect(note).toBeHidden();
  await page.keyboard.press('ArrowLeft');
  await expect(more).toBeVisible();
  await expect(note).toBeHidden();

  await more.dblclick();
  await expect(note).toBeVisible();
  await expect(page.locator('.modal')).toHaveCount(0);

  await note.locator('.day-note-day').click();
  await expect(page).toHaveURL(new RegExp(`view=day&date=${day}`));
});
