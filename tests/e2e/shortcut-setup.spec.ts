import { expect, test } from '@playwright/test';
import { DEV_USER_ID, proofShot, service, signIn } from './helpers';

// Settings → Quick add from your iPhone → Manage: make the key and copy what the shortcut needs.

test.beforeEach(async () => {
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  // Start with no quick-add key.
  await service.from('user_secrets').update({ quick_add_token_hash: null, quick_add_token_created_at: null, quick_add_token_last_used_at: null }).eq('user_id', DEV_USER_ID);
});

test('set up quick add from the iPhone: make a key, see the header value, replace the key', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', (d) => (dialogs.push(d.message()), void d.accept()));
  await signIn(page);

  await page.getByRole('link', { name: 'Settings' }).first().click();
  // The card is just a way in: always "Manage", no status tag.
  const row = page.locator('#quick-add');
  await expect(row.locator('.status-pill')).toHaveCount(0);
  await row.getByRole('link', { name: 'Manage' }).click();
  await expect(page).toHaveURL(/\/settings\/shortcut$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Quick add from your iPhone' })).toBeVisible();
  // No status tag, no "Check it" step and no notifications here.
  await expect(page.locator('.status-pill')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Check it' })).toHaveCount(0);
  await expect(page.locator('#notifications')).toHaveCount(0);
  // No iCloud link configured: the build-it-yourself steps show, with the address to paste.
  await expect(page.getByRole('link', { name: 'Get the Penciled shortcut' })).toHaveCount(0);
  await expect(page.getByLabel('Address', { exact: true })).toHaveText(/\/api\/quick-add$/);
  const showAlert = page.getByRole('listitem').filter({ hasText: /^Add If/ });
  await showAlert.scrollIntoViewIfNeeded();
  await expect(showAlert).toContainText('Show Notification');
  await proofShot(page, 'shortcut-steps');

  let key = '';
  await test.step('make the key (first time: no warning); the header value is ready to copy', async () => {
    await page.getByRole('button', { name: 'Make my key' }).click();
    key = (await page.getByLabel('Key', { exact: true }).textContent()) ?? '';
    expect(key.length).toBeGreaterThanOrEqual(20);
    await expect(page.getByLabel('Authorization value', { exact: true })).toHaveText(`Bearer ${key}`);
    expect(dialogs).toEqual([]);
    const res = await page.request.post('/api/quick-add', { headers: { Authorization: `Bearer ${key}` }, data: { text: 'test' } });
    expect(await res.json()).toMatchObject({ action: 'test' });
  });

  await test.step('the key is gone after leaving', async () => {
    await page.getByRole('link', { name: 'Settings' }).first().click();
    await page.locator('#quick-add').getByRole('link', { name: 'Manage' }).click();
    await expect(page.getByLabel('Key', { exact: true })).toHaveCount(0);
  });

  await test.step('a new key warns first and the old one stops working', async () => {
    await page.getByRole('button', { name: 'Make a new key' }).click();
    expect(dialogs).toEqual([expect.stringContaining('Make a new key?')]);
    const fresh = await page.getByLabel('Key', { exact: true }).textContent();
    expect(fresh).not.toBe(key);
    const old = await page.request.post('/api/quick-add', { headers: { Authorization: `Bearer ${key}` }, data: { text: 'test' } });
    expect(old.status()).toBe(401);
    expect(await old.json()).toMatchObject({ alert: expect.stringMatching(/^Failed: This key doesn’t work/) });
  });
});
