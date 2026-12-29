import { expect, test, type Page } from '@playwright/test';
import { proofShot, service } from './helpers';

const PASSWORD = 'graphite-42';

const shots = async (page: Page, name: string) => {
  await proofShot(page, name);
  if (!process.env.PROOF_DIR) return;
  const theme = (value: string) => page.evaluate((t) => void (document.documentElement.dataset.theme = t), value);
  await theme('dark');
  await proofShot(page, `${name}-dark`);
  await theme('light');
};

async function withAccount(name: string, act: (email: string) => Promise<void>, make = true) {
  const email = `e2e-${name}-${crypto.randomUUID()}@penciled.local`;
  if (make) await service.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  try {
    await act(email);
  } finally {
    const { data } = await service.auth.admin.listUsers({ perPage: 1000 });
    const user = data?.users.find((u) => u.email === email);
    if (user) await service.auth.admin.deleteUser(user.id);
  }
}

const form = (page: Page) => ({
  email: page.getByLabel('Email'),
  password: page.locator('input[name=password]'),
  signIn: page.getByRole('button', { name: 'Sign in', exact: true }),
  create: page.getByRole('button', { name: 'Create account', exact: true }),
  toCreate: page.getByRole('button', { name: 'Create an account' }),
  problem: page.getByRole('alert'),
});

test('sign in: a mistake is named on its own field and goes away as you fix it', async ({ page }) => {
  await withAccount('mistakes', async (email) => {
    await page.goto('/');
    const f = form(page);
    await shots(page, 'sign-in-start');
    await f.signIn.click();
    await expect(f.problem).toHaveText('Type your email.');
    await expect(f.email).toBeFocused();
    await f.email.fill('sam@');
    await expect(f.problem).toHaveCount(0);
    await f.signIn.click();
    await expect(f.problem).toHaveText(/whole email address/);
    await shots(page, 'sign-in-half-email');
    await f.email.fill(email);
    await f.password.fill('graphite-24');
    await f.signIn.click();
    await expect(f.problem).toHaveText('That email and password don’t match.');
    await expect(f.password).toBeFocused();
    await expect(f.password).toHaveAttribute('aria-invalid', 'true');
    await page.getByRole('button', { name: 'Show what you typed' }).click();
    await expect(f.password).toHaveAttribute('type', 'text');
    await expect(f.password).toHaveValue('graphite-24');
    await shots(page, 'sign-in-wrong-password');
    await f.password.fill(PASSWORD);
    await expect(f.problem).toHaveCount(0);
    await f.signIn.click();
    await expect(page.locator('.month')).toBeVisible();
  });
});

test('create account: an email that already has one signs in, or says the password is different', async ({ page }) => {
  await withAccount('taken', async (email) => {
    await page.goto('/');
    const f = form(page);
    await f.toCreate.click();
    await f.email.fill(email);
    await f.password.fill('tiny');
    await f.create.click();
    await expect(f.problem).toHaveText('Use at least 6 characters.');
    await f.password.fill('graphite-24');
    await f.create.click();
    await expect(f.problem).toHaveText(/already have an account/);
    await expect(f.signIn).toBeVisible();
    await expect(f.email).toHaveValue(email);
    await shots(page, 'create-account-taken');
    await f.toCreate.click();
    await f.password.fill(PASSWORD);
    await f.create.click();
    await expect(page.locator('.month')).toBeVisible();
  });
});

test('sign in: no connection is never blamed on the password', async ({ page }) => {
  await page.goto('/');
  await page.route('**/auth/v1/token*', (r) => r.abort('failed'));
  const f = form(page);
  await f.email.fill('sam@school.edu');
  await f.password.fill(PASSWORD);
  await f.signIn.click();
  await expect(f.problem).toHaveText(/offline|Couldn’t reach/);
  await expect(f.password).toHaveValue(PASSWORD);
  await shots(page, 'sign-in-offline');
});

test('sign in: the form stays put while its answer is on the way', async ({ page }) => {
  await page.goto('/');
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/auth/v1/token*', async (r) => {
    await held;
    await r.fallback();
  });
  const f = form(page);
  await f.email.fill('sam@school.edu');
  await f.password.fill(PASSWORD);
  await f.signIn.click();
  await expect(page.getByRole('button', { name: 'Signing in…' })).toBeVisible();
  await f.toCreate.click({ force: true });
  answer();
  await expect(f.problem).toHaveText('That email and password don’t match.');
  await expect(f.signIn).toBeVisible();
});
