import { expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

export const DEV_USER_ID = '11111111-1111-1111-1111-111111111111';
export const CS_ID = 'c0000000-0000-0000-0000-000000000001';
export const MATH_ID = 'c0000000-0000-0000-0000-000000000002';
export const service = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

export async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill('dev@penciled.local');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.month')).toBeVisible();
}

export const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;

export const item = (page: Page, text: string) => page.locator('.hg-block, .agenda-item', { hasText: text });

export async function openAddSheet(page: Page) {
  if (phone(page)) await page.locator('.fab').click();
  else await page.getByRole('button', { name: /Add anything/ }).click();
  await expect(page.getByLabel('Quick add')).toBeFocused();
}

export const NY = 'America/New_York';
// Core flows at phone (390px) and laptop (1280px) widths. Runs as the seeded dev user; every test cleans up after itself.
export const TITLE = 'E2E study session';
export const WORK = 'E2E due item';

export const firstClassId = async () => (await service.from('classes').select('id').eq('user_id', DEV_USER_ID).order('name').limit(1).single()).data!.id;
export const cleanWork = () => service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', `${WORK}%`);

export async function startClean() {
  // No auto Canvas sync on open, and nothing left over from an earlier failed run.
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
}

export async function clearPadTabs() {
  await service.from('scratch_tabs').delete().eq('user_id', DEV_USER_ID);
}

export async function firstNote(): Promise<string | undefined> {
  return (await service.from('scratch_tabs').select('body').eq('user_id', DEV_USER_ID).order('created_at').limit(1).maybeSingle()).data?.body;
}

export async function pullSheet(page: Page, { by, slow = false }: { by?: number; slow?: boolean } = {}) {
  await page.locator('.modal').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const head = (await page.locator('.modal-head').boundingBox())!;
  const x = head.x + head.width * 0.3;
  const y = head.y + 8;
  const to = by === undefined ? page.viewportSize()!.height - 10 : y + by;
  const cdp = await page.context().newCDPSession(page);
  let at = Date.now() / 1000;
  const send = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', toY: number, buttons: number, wait = 0) =>
    cdp.send('Input.dispatchMouseEvent', { type, x, y: toY, button: 'left', buttons, clickCount: 1, timestamp: (at += wait / 1000) });
  await send('mousePressed', y, 1);
  for (let i = 1; i <= 6; i++) await send('mouseMoved', y + ((to - y) * i) / 6, 1, 8);
  await send('mouseReleased', to, 0, slow ? 200 : 8);
  await cdp.detach();
}

export async function proofShot(page: Page, name: string) {
  const dir = process.env.PROOF_DIR;
  if (!dir) return;
  await page.evaluate(() =>
    Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))),
  );
  await page.screenshot({ path: `${dir}/${name}-${phone(page) ? 'phone' : 'laptop'}.png` });
}
