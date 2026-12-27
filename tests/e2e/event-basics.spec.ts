import { expect, test } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, NY, openAddSheet, OTHER_USER_ID, proofShot, service, signIn, startClean, TITLE } from './helpers';

test.beforeEach(startClean);

test('add, edit, complete and delete an item', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await signIn(page);

  await test.step('add with a sentence', async () => {
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(`${TITLE} tomorrow 3pm`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast')).toContainText(`Added ${TITLE}`);
  });

  await test.step('open it from the toast and edit it', async () => {
    await page.locator('.toast').getByRole('button', { name: new RegExp(`Added ${TITLE}`) }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText(TITLE);
    await sheet.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Title').fill(`${TITLE} edited`);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first()).toBeVisible();
  });

  await test.step('mark it done', async () => {
    await page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark done' }).click();
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} edited.*done`) }).first()).toBeVisible();
    await expect(page.locator('.toast')).toHaveCount(0);
    await page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first().click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Mark not done' })).toBeVisible();
  });

  await test.step('Cancel asks before dropping unsaved changes', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Title').fill(`${TITLE} not saved`);
    page.removeAllListeners('dialog');
    let asked = '';
    page.once('dialog', (d) => ((asked = d.message()), void d.dismiss()));
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => asked).toContain('without saving');
    await expect(page).toHaveURL(/\/events\//);
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).not.toHaveURL(/\/events\//);
    page.on('dialog', (d) => d.accept());
  });

  await test.step('delete it', async () => {
    const popup = page.getByRole('dialog');
    if (!(await popup.isVisible())) await page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first().click();
    await popup.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: /Delete event/ }).click();
    // The form navigates back only after the delete went through.
    await expect(page).not.toHaveURL(/\/events\//);
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} edited`) })).toHaveCount(0);
    const { count } = await service.from('events').select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
    expect(count).toBe(0);
  });
});

test('a delete on another device goes from the screen; another user’s delete reloads nothing', async ({ page }) => {
  const tomorrow = zonedToUtc(addDays(todayIn(NY), 1), '15:00', NY).toISOString();
  const add = async (user_id: string, title: string) => (await service.from('events').insert({ user_id, title, starts_at: tomorrow }).select('id').single().throwOnError()).data.id;
  const remove = (id: string) => service.from('events').delete().eq('id', id).throwOnError();
  const [mine, theirs] = [await add(DEV_USER_ID, `${TITLE} elsewhere`), await add(OTHER_USER_ID, `${TITLE} not mine`)];
  try {
    const joined = page.waitForEvent('websocket').then((ws) => ws.waitForEvent('framereceived', (f) => f.payload.includes('Subscribed to PostgreSQL')));
    await signIn(page);
    await joined;
    const shown = page.getByRole('button', { name: new RegExp(`${TITLE} elsewhere`) }).first();
    await expect(shown).toBeVisible();
    await page.waitForLoadState('networkidle');

    let reloads = 0;
    page.on('request', (r) => { if (r.method() === 'GET' && r.url().includes('/rest/v1/events')) reloads++; });
    await remove(theirs);
    await page.waitForTimeout(2_000);
    expect(reloads).toBe(0);

    await remove(mine);
    await expect(shown).toHaveCount(0);
    expect(reloads).toBeGreaterThan(0);
  } finally {
    await Promise.all([remove(mine), remove(theirs)]);
  }
});

test('a weekly event that would end before its first day is not saved, and says why', async ({ page }) => {
  const saved = async () => (await service.from('events').select('id').eq('user_id', DEV_USER_ID).eq('title', `${TITLE} weekly`).throwOnError()).data!.length;
  await signIn(page);
  await page.goto('/events/new?date=2027-03-01&start=15:00&end=16:00');
  await page.getByLabel('Title').fill(`${TITLE} weekly`);
  await page.getByRole('button', { name: 'Weekly' }).click();
  await page.getByLabel('Until (optional)').fill('2027-02-22');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Choose a later “Until” date');
  await expect(page).toHaveURL(/\/events\/new/);
  await proofShot(page, 'weekly-until');
  expect(await saved()).toBe(0);

  await page.getByLabel('Until (optional)').fill('2027-03-01');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: new RegExp(`${TITLE} weekly`) }).first()).toBeVisible();
  expect(await saved()).toBe(1);
  await startClean();
});
