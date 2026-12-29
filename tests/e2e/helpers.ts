import { expect, type Locator, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const COPY = Number(process.env.TEST_PARALLEL_INDEX ?? 0);
export const copyId = (id: string, copy = COPY) => (copy ? id.slice(0, 14) + String(copy).padStart(4, '0') + id.slice(18) : id);
const copyEmail = (name: string) => `${name}${COPY || ''}@penciled.local`;

export const DEV_USER_ID = copyId('11111111-1111-1111-1111-111111111111');
export const DEV_EMAIL = copyEmail('dev');
export const OTHER_USER_ID = copyId('22222222-2222-2222-2222-222222222222');
export const OTHER_EMAIL = copyEmail('other');
export const SEMESTER_ID = copyId('a0000000-0000-0000-0000-000000000001');
export const CS_ID = copyId('c0000000-0000-0000-0000-000000000001');
export const MATH_ID = copyId('c0000000-0000-0000-0000-000000000002');
const SUPABASE_URL = process.env.SUPABASE_URL!;
export const DEV_SERVER = `http://localhost:${Number(process.env.E2E_PORT) || 5174}`;
const BUILT_APP = `http://localhost:${(Number(process.env.E2E_PORT) || 5174) + 1}`;
export const service = createClient(SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

let savedSession: string | undefined;

async function session() {
  if (savedSession) return savedSession;
  const { auth } = createClient(SUPABASE_URL, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await auth.signInWithPassword({ email: DEV_EMAIL, password: 'password123' });
  if (error) throw error;
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID);
  return (savedSession = JSON.stringify(data.session));
}

export async function signIn(page: Page) {
  const stored = [{ name: `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`, value: await session() }];
  await page.context().setStorageState({ cookies: [], origins: [BUILT_APP, DEV_SERVER].map((origin) => ({ origin, localStorage: stored })) });
  page.context().on('request', (r) => {
    if (r.url().includes('/auth/v1/logout')) savedSession = undefined;
  });
  await page.goto('/');
  await expect(page.locator('.month')).toBeVisible();
}

export const keepSignedIn = (page: Page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!;
  const session = JSON.parse(localStorage.getItem(key)!);
  localStorage.setItem(key, JSON.stringify({ ...session, expires_at: session.expires_at + 40 * 86_400 }));
});

export async function signInWithForm(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill(DEV_EMAIL);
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

export async function openColorWheel(page: Page) {
  await page.getByRole('button', { name: 'Add Color' }).click();
  await page.getByRole('button', { name: 'Choose a color' }).click();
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

export async function swipeAcross(page: Page, on: Locator, share: number, onWay?: (moveBy: (px: number) => Promise<unknown>) => Promise<unknown>) {
  await atRest(page);
  const box = (await on.boundingBox())!;
  const y = box.y + box.height / 2;
  const from = box.x + box.width * (0.5 - share / 2);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + (box.width * share * i) / 8, y }] });
  await onWay?.((px) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + px, y }] }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

export async function pullCard(page: Page, card: Locator, share: number, onWay?: (moveBy: (px: number) => Promise<unknown>) => Promise<unknown>) {
  if (phone(page)) return swipeAcross(page, card, share, onWay);
  await atRest(page);
  const box = (await card.boundingBox())!;
  const y = box.y + box.height / 2;
  const from = box.x + box.width * (0.5 - share / 2);
  await page.mouse.move(from, y);
  await page.mouse.down();
  await page.mouse.move(from + box.width * share, y, { steps: 8 });
  await onWay?.((px) => page.mouse.move(from + px, y));
  await page.mouse.up();
}

export const swipeCard = (page: Page, card: Locator, decision: 'approve' | 'reject') => pullCard(page, card, decision === 'approve' ? 0.5 : -0.5);

export async function touchPullSheet(page: Page, by: number, { slow = false }: { slow?: boolean } = {}) {
  await atRest(page);
  const head = (await page.locator('.modal-head').boundingBox())!;
  const x = head.x + head.width * 0.3;
  const y = head.y + 8;
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', toY?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: toY === undefined ? [] : [{ x, y: toY }] });
  await send('touchStart', y);
  for (let i = 1; i <= 12; i++) {
    await send('touchMove', y + (by * i) / 12);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  if (slow) await page.waitForTimeout(200);
  await send('touchEnd');
  await cdp.detach();
}

export const atRest = (page: Page) => page.evaluate(async () => {
  await Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})));
});

export async function proofShot(page: Page, name: string) {
  const dir = process.env.PROOF_DIR;
  if (!dir) return;
  await atRest(page);
  await page.screenshot({ path: `${dir}/${name}-${phone(page) ? 'phone' : 'laptop'}.png` });
}
