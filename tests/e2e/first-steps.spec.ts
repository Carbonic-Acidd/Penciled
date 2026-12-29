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

async function newStudent(page: Page, act: (userId: string) => Promise<void>) {
  const email = `e2e-first-steps-${crypto.randomUUID()}@penciled.local`;
  const { data, error } = await service.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  try {
    await page.route('**/api/canvas-feed', (r) => r.fulfill({ json: { connected: false, usingFixtures: false, hint: null } }));
    await page.goto('/');
    await page.getByLabel('Email').fill(email);
    await page.locator('input[name=password]').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.locator('.month')).toBeVisible();
    await act(data.user.id);
  } finally {
    await service.auth.admin.deleteUser(data.user.id);
  }
}

const card = (page: Page) => page.getByRole('region', { name: 'Let’s fill this in' });

test('first steps: a new calendar shows three ways to start, and crosses off what you did', async ({ page }) => {
  await newStudent(page, async (userId) => {
    await expect(card(page).getByRole('listitem')).toHaveCount(3);
    await card(page).scrollIntoViewIfNeeded();
    await shots(page, 'first-steps-new');

    await card(page).getByRole('button', { name: /Add something in a sentence/ }).click();
    const field = page.getByLabel('Quick add');
    await expect(field).toBeFocused();
    await field.fill('Lunch with Sam tomorrow at noon');
    await page.evaluate(() => document.addEventListener('animationstart', (e) => {
      if (e.animationName === 'first-step-draw') document.documentElement.dataset.drawn = e.animationName;
    }));
    await field.press('Enter');
    await expect(card(page).getByRole('button', { name: /^Done: .*sentence/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dataset.drawn)).toBe('first-step-draw');
    expect((await service.from('events').select('id').eq('user_id', userId)).data).toHaveLength(1);
    await card(page).scrollIntoViewIfNeeded();
    await shots(page, 'first-steps-one-done');

    await card(page).getByRole('button', { name: /Add your semester/ }).click();
    await page.getByRole('button', { name: 'Add semester', exact: true }).click();
    await expect(page.locator('.notebook-add')).toBeVisible();
    await page.getByRole('link', { name: 'Calendar' }).first().click();
    await expect(card(page).getByRole('button', { name: /Add your first class/ })).toBeVisible();
  });
});

test('first steps: Canvas goes to its setup, and the card leaves with the first class', async ({ page }) => {
  await newStudent(page, async (userId) => {
    await card(page).getByRole('button', { name: /Connect Canvas/ }).click();
    await expect(page.locator('#canvas')).toBeInViewport();
    await page.unroute('**/api/canvas-feed');
    await page.route('**/api/canvas-feed', (r) => r.fulfill({ json: { connected: true, usingFixtures: false, hint: null } }));
    await page.goto('/');
    await expect(card(page).getByRole('button', { name: /^Done: Connect Canvas/ })).toBeVisible();

    const { data: semester } = await service.from('semesters').insert({ user_id: userId, name: 'Spring', start_date: '2027-01-06', end_date: '2027-04-28' }).select('id').single();
    await service.from('classes').insert({ user_id: userId, semester_id: semester!.id, name: 'Biology', start_date: '2027-01-06', end_date: '2027-04-28' });
    await page.reload();
    await expect(page.locator('.month')).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });
});

test('first steps: the card still shows when its counts fail to load', async ({ page }) => {
  await page.route('**/rest/v1/semesters*', (r) => (r.request().method() === 'HEAD' ? r.fulfill({ status: 400 }) : r.fallback()));
  await newStudent(page, async () => {
    await expect(card(page).getByRole('button', { name: /Add your semester/ })).toBeVisible();
  });
});
