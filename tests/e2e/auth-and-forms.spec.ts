import { expect, test, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { addDays, todayIn } from '../../shared/time';

// Login and the coursework form, at phone and laptop widths. Cleans up after itself.
const DEV_USER_ID = '11111111-1111-1111-1111-111111111111';
const service = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const WORK = 'E2E form item';

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill('dev@penciled.local');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.month')).toBeVisible();
}

const cleanWork = () => service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', `${WORK}%`);

test.beforeEach(async () => {
  // No auto Canvas sync on open.
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
});

test('login: a wrong password is refused, a new account signs up, sign out returns to login', async ({ page }, info) => {
  const email = `e2e-${info.project.name}-${Date.now()}@penciled.local`;
  try {
    await page.goto('/');
    await page.getByLabel('Email').fill('dev@penciled.local');
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toBeVisible();

    // The default layout's tabs move with the arrow keys (a tablist); switching clears the error.
    const signInTab = page.getByRole('tab', { name: 'Sign in' });
    if (await signInTab.count()) {
      await signInTab.focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('tab', { name: 'New account' })).toBeFocused();
      await expect(page.getByRole('tab', { name: 'New account' })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('alert')).toHaveCount(0);
      await page.keyboard.press('Home');
      await expect(signInTab).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    }
    await expect(page.locator('.month')).toHaveCount(0);

    // The default sign-in layout (login-variant.ts) switches with a tab; the others with a link under the card.
    await page.getByRole('tab', { name: 'New account' }).or(page.getByRole('button', { name: 'Create an account' })).click();
    await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.locator('.month')).toBeVisible();

    await page.getByRole('link', { name: 'Settings' }).first().click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  } finally {
    const { data } = await service.auth.admin.listUsers({ perPage: 1000 });
    const user = data?.users.find((u) => u.email === email);
    if (user) await service.auth.admin.deleteUser(user.id);
  }
});

test('coursework form: create, edit and delete an assignment', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await cleanWork();
  const { data: cls } = await service.from('classes').select('id').eq('user_id', DEV_USER_ID).order('name').limit(1).single();
  const due = addDays(todayIn('America/New_York'), 1);
  try {
    await signIn(page);

    await test.step('create', async () => {
      await page.goto(`/coursework/new?class=${cls!.id}`);
      await expect(page.getByRole('heading', { level: 1, name: 'New coursework' })).toBeVisible();
      await page.getByLabel('Title').fill(WORK);
      await page.getByLabel('Due date').fill(due);
      await page.getByLabel('Due time').fill('17:00');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`date=${due}`));
      await expect(page.getByRole('button', { name: new RegExp(WORK) }).first()).toBeVisible();
      const { data } = await service.from('coursework').select('kind, source').eq('user_id', DEV_USER_ID).eq('title', WORK).single();
      expect(data).toEqual({ kind: 'assignment', source: 'manual' });
    });

    await test.step('edit', async () => {
      await page.getByRole('button', { name: new RegExp(WORK) }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Edit coursework' })).toBeVisible();
      await page.getByLabel('Title').fill(`${WORK} edited`);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('button', { name: new RegExp(`${WORK} edited`) }).first()).toBeVisible();
    });

    await test.step('delete', async () => {
      await page.getByRole('button', { name: new RegExp(`${WORK} edited`) }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
      await page.getByRole('button', { name: 'Delete assignment' }).click();
      await expect(page).not.toHaveURL(/\/coursework\//);
      await expect(page.getByRole('button', { name: new RegExp(WORK) })).toHaveCount(0);
      const { count } = await service.from('coursework').select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID).like('title', `${WORK}%`);
      expect(count).toBe(0);
    });
  } finally {
    await cleanWork();
  }
});

test('color wheel: a double tap on "Save and use" saves the color once', async ({ page }) => {
  const NAME = 'E2E Double Tap';
  const clean = () => service.from('saved_colors').delete().eq('user_id', DEV_USER_ID).ilike('name', NAME);
  await clean();
  try {
    await signIn(page);
    await page.goto('/events/new');
    await page.getByRole('button', { name: 'Choose a color' }).click();
    await page.getByLabel('Name to save this color as').fill(NAME);
    await page.getByRole('button', { name: 'Save and use' }).dblclick();
    const swatch = page.getByRole('group', { name: 'Color' }).getByRole('button', { name: NAME });
    await expect(swatch).toHaveAttribute('aria-pressed', 'true');
    await expect(swatch).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveCount(0);
    const { data } = await service.from('saved_colors').select('id').eq('user_id', DEV_USER_ID).ilike('name', NAME);
    expect(data).toHaveLength(1);
  } finally {
    await clean();
  }
});
