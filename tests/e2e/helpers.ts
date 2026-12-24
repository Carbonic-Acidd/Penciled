import { expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

export const DEV_USER_ID = '11111111-1111-1111-1111-111111111111';
export const service = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

export async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill('dev@penciled.local');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.month')).toBeVisible();
}

export const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;

export async function openAddSheet(page: Page) {
  if (phone(page)) await page.locator('.fab').click();
  else await page.getByRole('button', { name: /Add anything/ }).click();
  await expect(page.getByLabel('Quick add')).toBeFocused();
}

export async function pullSheet(page: Page, { by, slow = false }: { by?: number; slow?: boolean } = {}) {
  await page.locator('.modal').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const head = (await page.locator('.modal-head').boundingBox())!;
  const x = head.x + head.width * 0.3;
  const y = head.y + 8;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, by === undefined ? page.viewportSize()!.height - 10 : y + by, { steps: 6 });
  if (slow) await page.waitForTimeout(200);
  await page.mouse.up();
}

export async function proofShot(page: Page, name: string) {
  const dir = process.env.PROOF_DIR;
  if (!dir) return;
  await page.evaluate(() =>
    Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))),
  );
  await page.screenshot({ path: `${dir}/${name}-${phone(page) ? 'phone' : 'laptop'}.png` });
}
