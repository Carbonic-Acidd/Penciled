import { expect, test } from '@playwright/test';
import { DEV_USER_ID, item, service, signIn } from './helpers';

test('a weekly overnight event marked done shows as done on the day after it starts', async ({ page }) => {
  const TITLE = 'E2E Night Duty';
  const done = page.locator('.hg-block.done, .agenda-item.done');
  const cleanup = () => service.from('events').delete().eq('user_id', DEV_USER_ID).eq('title', TITLE);
  await cleanup();
  const { data: ev } = await service.from('events').insert({
    user_id: DEV_USER_ID, title: TITLE, starts_at: '2027-02-07T03:00:00Z', duration_minutes: 240, repeat: 'weekly', weekdays: [6], repeat_until: '2027-03-31',
  }).select('id').single();
  await service.from('occurrence_completions').insert({ user_id: DEV_USER_ID, event_id: ev!.id, occurrence_date: '2027-02-06' });
  try {
    await signIn(page);
    await page.goto('/?view=day&date=2027-02-07');
    await expect(item(page, TITLE)).toHaveCount(1);
    await expect(item(page, TITLE).and(done)).toHaveCount(1);
    await item(page, TITLE).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark not done' }).click();
    await expect(item(page, TITLE).and(done)).toHaveCount(0);
    await expect.poll(async () => (await service.from('occurrence_completions').select('id').eq('event_id', ev!.id)).data).toEqual([]);
  } finally {
    await cleanup();
  }
});
