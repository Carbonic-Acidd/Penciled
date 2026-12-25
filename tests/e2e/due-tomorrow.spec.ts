import { expect, test } from '@playwright/test';
import { dueTomorrowMessage, type DueWork } from '../../server/push/due-tomorrow-message';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, MATH_ID, proofShot, service, signIn } from './helpers';

const TITLE = 'Eigenvalue worksheet';
const tz = 'America/New_York';

test.afterEach(async () => {
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).eq('title', TITLE);
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
});

test('Settings says notifications include the evening reminder, light and dark', async ({ page }) => {
  await signIn(page);
  for (const theme of ['light', 'dark']) {
    await service.from('profiles').update({ theme }).eq('user_id', DEV_USER_ID);
    await page.goto('/settings');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const row = page.locator('#notifications');
    await expect(row).toContainText('an evening reminder of what’s due tomorrow');
    await expect(row.getByRole('button', { name: 'Turn on' })).toBeVisible();
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await proofShot(page, `notifications-${theme}`);
  }
});

test('tapping the reminder for one item opens that item on tomorrow’s day view', async ({ page }) => {
  const now = new Date();
  const tomorrow = addDays(todayIn(tz, now), 1);
  const { data } = await service.from('coursework')
    .insert({ user_id: DEV_USER_ID, class_id: MATH_ID, kind: 'assignment', title: TITLE, due_at: zonedToUtc(tomorrow, '23:59', tz).toISOString() })
    .select('id, title, kind, due_at, duration_minutes, class_id, classes(id, name, start_date, end_date, class_patterns(kind, weekdays, start_time, end_time))')
    .single<DueWork>();
  const message = dueTomorrowMessage([data!], tz, now)!;
  expect(message.title).toBe(`Due tomorrow: ${TITLE} at 11:59pm`);
  await signIn(page);
  await page.goto(message.url);
  await expect(page.getByRole('dialog').getByText(TITLE)).toBeVisible();
  expect(new URL(page.url()).searchParams.get('date')).toBe(tomorrow);
  await proofShot(page, 'tapped');
});
