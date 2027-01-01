import { expect, test } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, NY, openAddSheet, proofShot, service, signIn } from './helpers';

const TITLE = 'E2E days';
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const cleanUp = async () => void (await service.from('events').delete().eq('user_id', DEV_USER_ID).ilike('title', `%${TITLE}%`));
test.beforeEach(cleanUp);
test.afterEach(cleanUp);

test('quick add picks the real day when a name looks like a date or the time is said apart', async ({ page }) => {
  const day = addDays(todayIn(NY), 3);
  const weekday = WEEKDAYS[weekdayOf(day)];
  const at = (time: string) => zonedToUtc(day, time, NY).getTime();
  const stored = async () =>
    ((await service.from('events').select('title, starts_at').eq('user_id', DEV_USER_ID).ilike('title', `%${TITLE}%`).order('starts_at')).data ?? [])
      .map((row) => [row.title, new Date(row.starts_at).getTime()]);

  await signIn(page);
  await page.goto(`/?view=day&date=${day}`);
  for (const [said, title] of [
    [`${TITLE} call april ${weekday} 9am`, `${TITLE} call april`],
    [`${TITLE} sat prep ${weekday} 10am`, `${TITLE} sat prep`],
    [`1pm ${TITLE} dentist ${weekday}`, `${TITLE} dentist`],
  ]) {
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(said);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast').filter({ hasText: title })).toBeVisible();
  }

  await page.locator('.toast').getByRole('button', { name: 'Undo' }).focus();
  await proofShot(page, 'days-confirmation');
  await expect.poll(stored).toEqual([
    [`${TITLE} call april`, at('09:00')],
    [`${TITLE} sat prep`, at('10:00')],
    [`${TITLE} dentist`, at('13:00')],
  ]);
  for (const name of ['call april', 'sat prep', 'dentist']) await expect(page.getByText(`${TITLE} ${name}`).filter({ visible: true }).first()).toBeVisible();
  await page.goto(`/?view=day&date=${day}`);
  await expect(page.getByText(`${TITLE} dentist`).filter({ visible: true }).first()).toBeVisible();
  await proofShot(page, 'days-calendar');
});
