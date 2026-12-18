import { expect, test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

// Settings → Quick add from your iPhone → Set up: make the key, send a test, and see the iPhone's first request arrive.
const DEV_USER_ID = '11111111-1111-1111-1111-111111111111';
const service = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const countEvents = async () => (await service.from('events').select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID)).count;

test.beforeEach(async () => {
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  // Start with no quick-add key.
  await service.from('user_secrets').update({ quick_add_token_hash: null, quick_add_token_created_at: null, quick_add_token_last_used_at: null }).eq('user_id', DEV_USER_ID);
});

test('set up quick add from the iPhone: make a key, send a test, see the shortcut connect', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', (d) => (dialogs.push(d.message()), void d.accept()));
  await page.goto('/');
  await page.getByLabel('Email').fill('dev@penciled.local');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.month')).toBeVisible();

  await page.getByRole('link', { name: 'Settings' }).first().click();
  await page.locator('#quick-add').getByRole('link', { name: 'Set up' }).click();
  await expect(page).toHaveURL(/\/settings\/shortcut$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Quick add from your iPhone' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Not set up' })).toBeVisible();
  // No iCloud link configured: the build-it-yourself steps show, with the address to paste.
  await expect(page.getByRole('link', { name: 'Get the Penciled shortcut' })).toHaveCount(0);
  await expect(page.getByLabel('Address', { exact: true })).toHaveText(/\/api\/quick-add$/);

  let key = '';
  await test.step('make the key (first time: no warning)', async () => {
    await expect(page.getByRole('button', { name: 'Send a test' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Make my key' }).click();
    key = (await page.getByLabel('Key', { exact: true }).textContent()) ?? '';
    expect(key.length).toBeGreaterThanOrEqual(20);
    await expect(page.getByLabel('Authorization value', { exact: true })).toHaveText(`Bearer ${key}`);
    await expect(page.getByRole('status').filter({ hasText: 'Key made · waiting for your shortcut' })).toBeVisible();
    expect(dialogs).toEqual([]);
  });

  await test.step('Send a test: connected, nothing added, and not mistaken for the phone', async () => {
    const before = await countEvents();
    // Hold the answer for longer than one status check, so a check runs after the test's stamp but before the page hears back.
    await page.route('**/api/quick-add', async (route) => {
      const response = await route.fetch();
      await new Promise((r) => setTimeout(r, 5000));
      await route.fulfill({ response });
    });
    await page.getByRole('button', { name: 'Send a test' }).click();
    await expect(page.getByText('Penciled is connected. Nothing was added.')).toBeVisible({ timeout: 15_000 });
    await page.unroute('**/api/quick-add');
    await page.waitForTimeout(4500); // one more status check
    await expect(page.getByText('Your shortcut reached Penciled')).toHaveCount(0); // that was this page, not the phone
    expect(await countEvents()).toBe(before);
  });

  await test.step('the iPhone says "test": the page sees it arrive', async () => {
    const res = await page.request.post('/api/quick-add', { headers: { Authorization: `Bearer ${key}` }, data: { text: 'Testing.' } });
    expect(await res.json()).toMatchObject({ action: 'test' });
    await expect(page.getByText('Your shortcut reached Penciled. You’re all set.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('status').filter({ hasText: /^Connected · last used just now$/ })).toBeVisible();
  });

  await test.step('Settings shows it connected; the key is gone after leaving', async () => {
    await page.getByRole('link', { name: 'Settings' }).first().click();
    const row = page.locator('#quick-add');
    await expect(row).toContainText('Connected · last used just now');
    await row.getByRole('link', { name: 'Manage' }).click();
    await expect(page.getByLabel('Key', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Send a test' })).toHaveCount(0);
  });

  await test.step('a new key warns first and the old one stops working', async () => {
    await page.getByRole('button', { name: 'Make a new key' }).click();
    expect(dialogs).toEqual([expect.stringContaining('Make a new key?')]);
    const fresh = await page.getByLabel('Key', { exact: true }).textContent();
    expect(fresh).not.toBe(key);
    await expect(page.getByRole('status').filter({ hasText: 'Key made · waiting for your shortcut' })).toBeVisible();
    const old = await page.request.post('/api/quick-add', { headers: { Authorization: `Bearer ${key}` }, data: { text: 'test' } });
    expect(old.status()).toBe(401);
  });
});
