import { expect, test } from '@playwright/test';
import { addDays, todayIn, utcToZoned, weekdayOf } from '../../shared/time';
import { DEV_USER_ID, item, NY, openAddSheet, proofShot, service, signIn } from './helpers';

const TITLE = 'E2E times';
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const cleanUp = async () => {
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
};
test.beforeEach(cleanUp);
test.afterEach(cleanUp);

test('quick add reads times and lengths said the ordinary way', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  const date = addDays(todayIn(NY), 3);
  const day = WEEKDAYS[weekdayOf(date)];
  const said = [
    [`shift ${day} 10-2`, 'shift', '10:00', 240],
    [`study ${day} half past 3 1h30m`, 'study', '15:30', 90],
    [`dinner ${day} 630`, 'dinner', '18:30', 60],
  ] as const;

  for (const [text, title] of said) {
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(`${TITLE} ${text}`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast').filter({ hasText: `Added ${TITLE} ${title}` })).toBeVisible();
  }
  await proofShot(page, 'quick-add-times-added');

  const { data } = await service.from('events').select('title, starts_at, duration_minutes').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`).order('starts_at');
  expect(data!.map((e) => ({ title: e.title, ...utcToZoned(new Date(e.starts_at), NY), minutes: e.duration_minutes })))
    .toMatchObject(said.map(([, title, time, minutes]) => ({ title: `${TITLE} ${title}`, date, time, minutes })));

  await page.goto(`/?view=day&date=${date}`);
  await expect(item(page, `${TITLE} dinner`).first()).toBeVisible();
  await proofShot(page, 'quick-add-times-day');
});
