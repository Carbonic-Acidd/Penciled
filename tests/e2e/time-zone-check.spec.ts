import { expect, test, type Page } from '@playwright/test';
import { proofShot, service } from './helpers';

test.use({ timezoneId: 'America/Los_Angeles' });

const PASSWORD = 'graphite-42';

const shots = async (page: Page, name: string) => {
  await proofShot(page, name);
  if (!process.env.PROOF_DIR) return;
  const theme = (value: string) => page.evaluate((t) => void (document.documentElement.dataset.theme = t), value);
  await theme('dark');
  await proofShot(page, `${name}-dark`);
  await theme('light');
};
const LA = 'America/Los_Angeles';
const zoneOf = async (userId: string) => (await service.from('profiles').select('timezone').eq('user_id', userId).single()).data!.timezone;
const check = (page: Page) => page.getByRole('region', { name: /Pacific time/ });

async function enter(page: Page, email: string, button: string) {
  await page.getByLabel('Email').fill(email);
  await page.locator('input[name=password]').fill(PASSWORD);
  await page.getByRole('button', { name: button, exact: true }).click();
  await expect(page.locator('.month')).toBeVisible();
}

async function easternStudent(page: Page, act: (userId: string) => Promise<void>) {
  const email = `e2e-zone-${crypto.randomUUID()}@penciled.local`;
  const { data, error } = await service.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  try {
    await service.from('events').insert({ user_id: data.user.id, title: 'Call home', starts_at: new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000).toISOString(), duration_minutes: 30 });
    await service.from('profiles').update({ created_at: '2026-01-01T00:00:00Z' }).eq('user_id', data.user.id);
    await page.goto('/');
    await enter(page, email, 'Sign in');
    await act(data.user.id);
  } finally {
    await service.auth.admin.deleteUser(data.user.id);
  }
}

test('time zone: a new account starts in the zone it was made in, with nothing to ask', async ({ page }) => {
  const email = `e2e-zone-${crypto.randomUUID()}@penciled.local`;
  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await enter(page, email, 'Create account');
    const { data } = await service.auth.admin.listUsers({ perPage: 1000 });
    const id = data.users.find((u) => u.email === email)!.id;
    await expect.poll(() => zoneOf(id)).toBe(LA);
    await expect(check(page)).toHaveCount(0);
  } finally {
    const { data } = await service.auth.admin.listUsers({ perPage: 1000 });
    const user = data?.users.find((u) => u.email === email);
    if (user) await service.auth.admin.deleteUser(user.id);
  }
});

test('time zone: a device somewhere else asks once, and using its zone moves the calendar', async ({ page }) => {
  await easternStudent(page, async (userId) => {
    await expect(check(page)).toBeVisible();
    await shots(page, 'time-zone-asks');
    await page.route('**/rest/v1/profiles*', (r) => (r.request().method() === 'PATCH' ? r.fulfill({ status: 500, json: { message: 'no' } }) : r.fallback()));
    await check(page).getByRole('button', { name: 'Use Pacific time' }).click();
    await expect(check(page).getByRole('alert')).toBeVisible();
    await page.unroute('**/rest/v1/profiles*');
    await check(page).getByRole('button', { name: 'Use Pacific time' }).click();
    await expect(check(page)).toHaveCount(0);
    expect(await zoneOf(userId)).toBe(LA);
    await shots(page, 'time-zone-switched');
  });
});

test('time zone: keeping yours is remembered on this device', async ({ page }) => {
  await easternStudent(page, async (userId) => {
    await check(page).getByRole('button', { name: 'Keep Eastern time' }).click();
    await expect(check(page)).toHaveCount(0);
    await expect(page.locator('#main')).toBeFocused();
    await page.reload();
    await expect(page.locator('.month')).toBeVisible();
    await expect(check(page)).toHaveCount(0);
    expect(await zoneOf(userId)).toBe('America/New_York');
  });
});
