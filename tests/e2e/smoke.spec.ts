import { expect, test } from '@playwright/test';
import { DEV_USER_ID, service, signIn } from './helpers';


async function forgetCanvas() {
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID);
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).not('canvas_assignment_id', 'is', null);
  await service.from('canvas_courses').delete().eq('user_id', DEV_USER_ID);
}

test.beforeAll(async () => {
  // Start from "Canvas never synced" for the dev user, without touching the rest of the seed.
  await forgetCanvas();
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID); // no auto-sync on open
});
test.afterAll(forgetCanvas);

test('quick add, Canvas review, complete, and the ICS feed', async ({ page }) => {
  page.on('dialog', (d) => d.accept());

  await test.step('sign in to the month view', async () => {
    await signIn(page);
  });

  await test.step('quick add keeps "Generate" and can be undone', async () => {
    const inTwoDays = new Date(Date.now() + 2 * 86_400_000);
    const weekday = (style: 'long' | 'short') => inTwoDays.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: style });
    await page.locator('.fab').click();
    await page.getByLabel('Quick add').fill(`Generate club meeting ${weekday('long')} 7pm in Curry`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast')).toContainText(`Added Generate club meeting at Curry ${weekday('short')} 7–8pm`);
    // The seed already has past club meetings; Undo takes away just the new one.
    const meetings = page.locator('[data-item-id]', { hasText: 'Generate club meeting' });
    await expect(meetings).not.toHaveCount(0);
    const withNew = await meetings.count();
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    // Undo erases the new item off the calendar (no message): the toast goes and so does the item.
    await expect(page.locator('.toast')).toHaveCount(0);
    await expect(meetings).toHaveCount(withNew - 1);
  });

  await test.step('Sync now puts Canvas items in the review list, not the calendar', async () => {
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Sync now' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Synced' })).toContainText('8 new');
    await page.getByRole('link', { name: /^Inbox/ }).click();
    await expect(page.locator('.review-item')).toHaveCount(8);
  });

  await test.step('approve all puts them on the calendar', async () => {
    await page.getByRole('button', { name: /Approve all/ }).click();
    await expect(page.getByText('All caught up')).toBeVisible();
    // The cards leave at once; the approval lands on the server a moment later.
    const lab = async () => (await service.from('coursework').select('due_at').eq('user_id', DEV_USER_ID).eq('title', 'Lab 9').maybeSingle()).data;
    await expect.poll(lab).not.toBeNull();
    const date = new Date((await lab())!.due_at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    await page.goto(`/?view=day&date=${date}`);
    await expect(page.locator('.agenda-item', { hasText: 'Lab 9' })).toBeVisible();
  });

  await test.step('completing an item fades it', async () => {
    await page.locator('.agenda-item', { hasText: 'Lab 9' }).locator('.agenda-open').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark done' }).click();
    await expect(page.locator('.agenda-item.done', { hasText: 'Lab 9' })).toBeVisible();
  });

  await test.step('the ICS feed leaves out the completed item', async () => {
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Create subscription link' }).click();
    const link = (await page.locator('#ics .secret').innerText()).trim();
    const res = await page.request.get(link);
    expect(res.status()).toBe(200);
    const ics = (await res.text()).replace(/\r\n /g, '');
    expect(ics).toContain('Due: Problem Set 11');
    expect(ics).not.toContain('Lab 9');
  });
});
