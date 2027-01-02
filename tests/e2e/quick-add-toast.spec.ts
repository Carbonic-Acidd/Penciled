import { expect, test } from '@playwright/test';
import { resetToken } from '../../server/tokens';
import { DEV_USER_ID, item, openAddSheet, proofShot, service, signIn, startClean, TITLE } from './helpers';

const quickAddEvents = async () => (await service.from('events').select('id').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`)).data;

const cleanQuickAdds = async () => {
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  await service.from('quick_add_batches').delete().eq('user_id', DEV_USER_ID);
};

test.beforeEach(startClean);

test('quick-add toast: names fields copied from past events, but never the color', async ({ page }) => {
  const PARTY = 'E2E toast party';
  const clean = () => service.from('events').delete().eq('user_id', DEV_USER_ID).eq('source', 'quick_add').or(`title.like.${PARTY}%,title.eq.Generate club meeting`);
  await clean();
  try {
    await signIn(page);
    const toast = page.locator('.toast');
    // Only the color was filled (from the saved "Parties" color): no note at all.
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(`${PARTY} tomorrow 9pm`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(toast).toContainText(`Added ${PARTY}`);
    await toast.getByRole('button', { name: 'Undo' }).focus(); // holds the toast's countdown
    await expect(toast).not.toContainText('Filled in');
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(toast).toHaveCount(0);

    // Time, length, place and color come from past club meetings: the note lists all but the color.
    await page.reload();
    await expect(page.locator('.month')).toBeVisible();
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill('Generate club meeting');
    await page.getByLabel('Quick add').press('Enter');
    await expect(toast).toContainText('Filled in from past events: time, duration, location');
    await toast.getByRole('button', { name: 'Undo' }).focus();
    await expect(toast).not.toContainText('color');
    await toast.getByRole('button', { name: 'Undo' }).click();
  } finally {
    await clean();
  }
});

test('“delete” takes an event off the calendar, “cancel” only crosses it off, and Undo brings it back', async ({ page }) => {
  const PIANO = `${TITLE} piano`;
  const { data: piano } = await service.from('events')
    .insert({ user_id: DEV_USER_ID, title: PIANO, starts_at: new Date(Date.now() + 86_400_000).toISOString(), notes: 'Bring the red book' }).select('*').single().throwOnError();
  const row = async () => (await service.from('events').select('*').eq('id', piano!.id).maybeSingle().throwOnError()).data;
  const say = async (text: string) => {
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(text);
    await page.getByLabel('Quick add').press('Enter');
  };
  const toast = page.locator('.toast');
  const undo = async () => {
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(toast).toHaveCount(0);
  };
  try {
    await signIn(page);
    await page.goto('/?view=day');
    await say(`cancel ${PIANO}`);
    await expect(toast).toContainText(`Marked done: ${PIANO}`);
    await toast.getByRole('button', { name: 'Undo' }).focus();
    expect((await row())?.is_completed).toBe(true);
    await expect(item(page, PIANO).filter({ visible: true }).first()).toBeVisible();
    await proofShot(page, 'cancel-crosses-off');
    await undo();
    await expect.poll(async () => (await row())?.is_completed).toBe(false);

    await say(`delete ${PIANO}`);
    await expect(toast).toContainText(`Deleted: ${PIANO}`);
    await toast.getByRole('button', { name: 'Undo' }).focus();
    expect(await row()).toBeNull();
    await expect(item(page, PIANO).filter({ visible: true })).toHaveCount(0);
    await proofShot(page, 'delete-removes');
    await undo();
    await expect.poll(row).toMatchObject({ title: PIANO, notes: 'Bring the red book', is_completed: false });
    await expect(item(page, PIANO).filter({ visible: true }).first()).toBeVisible();
    await proofShot(page, 'delete-undone');
  } finally {
    await cleanQuickAdds();
  }
});

test('an Undo that fails keeps its button, and the next try brings the deleted event back', async ({ page }) => {
  const PIANO = `${TITLE} piano`;
  const { data: piano } = await service.from('events')
    .insert({ user_id: DEV_USER_ID, title: PIANO, starts_at: new Date(Date.now() + 86_400_000).toISOString() }).select('id').single().throwOnError();
  const row = async () => (await service.from('events').select('title').eq('id', piano!.id).maybeSingle().throwOnError()).data;
  const toast = page.locator('.toast');
  const undo = toast.getByRole('button', { name: 'Undo' });
  const batches = '**/rest/v1/quick_add_batches*';
  try {
    await signIn(page);
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(`delete ${PIANO}`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(toast).toContainText(`Deleted: ${PIANO}`);
    await page.route(batches, (route) => route.fulfill({ status: 500, json: { message: 'upstream error' } }));
    await undo.click();
    await expect(toast).toContainText('Couldn’t undo. Check your connection and try again.');
    await expect(toast).toContainText(`Deleted: ${PIANO}`);
    expect(await row()).toBeNull();
    await undo.focus();
    await proofShot(page, 'undo-failed-delete');
    await page.unroute(batches);
    await undo.click();
    await expect.poll(row).toEqual({ title: PIANO });
    await expect(toast).toHaveCount(0);
  } finally {
    await cleanQuickAdds();
  }
});

test('a quick add from the Shortcut is undone from its notification', async ({ page }) => {
  const key = await resetToken(service, DEV_USER_ID, 'quick_add');
  try {
    await signIn(page);
    const send = async () => {
      const res = await page.request.post('/api/quick-add', { headers: { Authorization: `Bearer ${key}` }, data: { text: `${TITLE} tomorrow 3pm` } });
      expect(res.status()).toBe(200);
      return res.json();
    };
    const added = await send();
    expect(await quickAddEvents()).toHaveLength(1);

    const link = `/?view=day&date=${added.date}&undo=${added.undoId}`;
    await page.goto(link);
    const toast = page.locator('.toast');
    await expect(toast).toContainText(`Added ${TITLE}`);
    await expect(page).toHaveURL(new RegExp(`\\?view=day&date=${added.date}$`));
    const undo = toast.getByRole('button', { name: 'Undo' });
    await undo.focus();
    await proofShot(page, 'push-undo-toast');
    await undo.click();
    await expect.poll(quickAddEvents).toEqual([]);
    await expect.poll(async () => (await service.from('quick_add_batches').select('undone_at').eq('id', added.undoId).single()).data?.undone_at).toBeTruthy();

    await page.goto(link);
    await expect(toast).toContainText('That quick add can’t be undone anymore.');
    await expect(toast.getByRole('button', { name: 'Undo' })).toHaveCount(0);
    await proofShot(page, 'push-undo-gone');

    const older = await send();
    await service.from('quick_add_batches').update({ created_at: new Date(Date.now() - 2 * 86_400_000).toISOString() }).eq('id', older.undoId);
    await page.goto(`/?view=day&date=${older.date}&undo=${older.undoId}`);
    await expect(toast).toContainText('That quick add can’t be undone anymore.');
    expect(await quickAddEvents()).toHaveLength(1);
  } finally {
    await cleanQuickAdds();
  }
});
