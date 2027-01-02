import { expect, test } from '@playwright/test';
import { DEV_USER_ID, item, NY, proofShot, service, signIn } from './helpers';

const TITLE = 'E2E Late show';
const setZone = (timezone: string) => service.from('profiles').update({ timezone }).eq('user_id', DEV_USER_ID).throwOnError();
const cleanup = async () => {
  await service.from('events').delete().eq('user_id', DEV_USER_ID).eq('title', TITLE).throwOnError();
  await setZone(NY);
};

test.beforeEach(cleanup);
test.afterEach(cleanup);

test('a weekly event keeps its hour after a timezone change, and can be marked done and edited there', async ({ page }) => {
  const { id } = (await service.from('events').insert({
    user_id: DEV_USER_ID, title: TITLE, starts_at: '2027-01-13T03:00:00Z', duration_minutes: 60, repeat: 'weekly', weekdays: [2],
  }).select('id').single().throwOnError()).data;
  const stored = async () => (await service.from('events').select('starts_at, weekdays, timezone').eq('id', id).single().throwOnError()).data;
  const marks = async () => (await service.from('occurrence_completions').select('occurrence_date').eq('event_id', id).throwOnError()).data.map((r) => r.occurrence_date);
  await signIn(page);
  await page.goto('/?view=day&date=2027-01-19');
  await expect(item(page, TITLE)).toContainText(/10(pm|–11pm)/);
  await setZone('Europe/London');

  await page.goto('/?view=day&date=2027-01-20');
  await expect(item(page, TITLE)).toContainText(/3(am|–4am)/);
  await item(page, TITLE).scrollIntoViewIfNeeded();
  await proofShot(page, 'weekly-event-in-london');
  await item(page, TITLE).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Weekly on Wed');
  await proofShot(page, 'weekly-event-details-in-london');
  await dialog.getByRole('button', { name: 'Mark done' }).click();
  await expect.poll(marks).toEqual(['2027-01-19']);
  await page.goto('/?view=day&date=2027-01-20');
  await expect(page.locator('.hg-block.done, .agenda-item.done', { hasText: TITLE })).toHaveCount(1);
  await page.goto('/?view=day&date=2027-01-13');
  await expect(item(page, TITLE)).toHaveCount(1);
  await expect(page.locator('.hg-block.done, .agenda-item.done', { hasText: TITLE })).toHaveCount(0);

  await page.goto(`/events/${id}`);
  await expect(page.getByRole('button', { name: 'Wednesday' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Tuesday' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByLabel('Location').or(page.getByRole('button', { name: 'Add Location' })).first().click();
  await page.getByLabel('Location').fill('Marino');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).not.toHaveURL(/events/);
  expect(await stored()).toMatchObject({ weekdays: [2], timezone: NY });

  await page.goto(`/events/${id}`);
  await page.getByLabel('Start', { exact: true }).fill('04:00');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).not.toHaveURL(/events/);
  const after = await stored();
  expect(after).toMatchObject({ weekdays: [3], timezone: 'Europe/London' });
  expect(Date.parse(after.starts_at)).toBe(Date.parse('2027-01-13T04:00:00Z'));
  expect(await marks()).toEqual(['2027-01-20']);
});
