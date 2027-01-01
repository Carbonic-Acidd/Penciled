import { expect, test } from '@playwright/test';
import { addDays, utcToZoned, weekdayOf } from '../../shared/time';
import { DEV_USER_ID, item, NY, openAddSheet, proofShot, service, signIn } from './helpers';

const TAG = 'E2Etidy';
const LINK = 'https://northeastern.zoom.us/j/123?pwd=AbC9xTn';
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

test.use({ serviceWorkers: 'block' });

const cleanUp = () => service.from('events').delete().eq('user_id', DEV_USER_ID).ilike('title', `%${TAG}%`);
test.beforeEach(cleanUp);
test.afterEach(cleanUp);

test('a messy sentence lands on the calendar as a calendar entry', async ({ page }) => {
  const date = addDays(utcToZoned(new Date(), NY).date, 3);
  const day = WEEKDAYS[weekdayOf(date)];
  await signIn(page);
  const add = async (sentence: string, title: string) => {
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(sentence);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast', { hasText: `Added ${title}` })).toBeVisible();
  };
  await add(`put ${TAG} dentist on my calendar for ${day} at 10am`, `${TAG} dentist`);
  await add(`please add a ${TAG} checkup on ${day} at 12pm thanks`, `${TAG} checkup`);
  await add(`remind me to ${TAG} zoom ${LINK} ${day} 2pm`, `${TAG} zoom`);
  await page.locator('.toast', { hasText: `${TAG} zoom` }).getByRole('button', { name: 'Undo' }).focus();
  await proofShot(page, 'tidy-titles-confirmation');

  const { data } = await service.from('events').select('title, location').eq('user_id', DEV_USER_ID).ilike('title', `%${TAG}%`).order('starts_at');
  expect(data).toEqual([
    { title: `${TAG} dentist`, location: null },
    { title: `${TAG} checkup`, location: null },
    { title: `${TAG} zoom`, location: LINK },
  ]);

  await page.goto(`/?view=day&date=${date}`);
  await expect(item(page, `${TAG} checkup`)).toBeVisible();
  await proofShot(page, 'tidy-titles-day');
});
