import { expect, test } from '@playwright/test';
import { DEV_USER_ID, openAddSheet, service, signIn, startClean, TITLE } from './helpers';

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
