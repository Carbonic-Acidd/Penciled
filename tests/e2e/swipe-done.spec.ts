import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { CS_ID, DEV_USER_ID, item, phone, proofShot, service, signIn } from './helpers';

const NY = 'America/New_York';
const SHORT = 'E2E swipe reading';
const LONG = 'E2E swipe write-up: read chapters four to six and write the two-page response';
const clean = () => service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', 'E2E swipe%');
const isDone = async (title: string) => (await service.from('coursework').select('is_completed').eq('user_id', DEV_USER_ID).eq('title', title).single()).data!.is_completed;

test.beforeEach(async ({ page }) => {
  test.skip(!phone(page), 'Swiping is for the phone lists.');
  await clean();
  const due_at = zonedToUtc(addDays(todayIn(NY), 1), '23:59', NY).toISOString();
  await service.from('coursework').insert([SHORT, LONG].map((title) => ({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'assignment' as const, title, due_at, source: 'manual' as const })));
  await signIn(page);
  await page.goto(`/?view=day&date=${addDays(todayIn(NY), 1)}`);
  await expect(item(page, SHORT)).toBeVisible();
});
test.afterEach(async () => {
  await clean();
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
});

async function finger(page: Page, title: string, letGoOf?: { lift: () => Promise<unknown> }) {
  await item(page, title).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const list = page.locator('[data-settle]').last();
  if (!letGoOf) await list.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));
  const box = (await item(page, title).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const y = box.y + 24;
  let at = 0.15;
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', share?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: share === undefined ? [] : [{ x: box.x + box.width * share, y }] });
  await letGoOf?.lift();
  await send('touchStart', at);
  return {
    async to(share: number) {
      const from = at;
      for (let i = 1; i <= 12; i++) {
        await send('touchMove', from + ((share - from) * i) / 12);
        await page.waitForTimeout(16);
      }
      at = share;
    },
    lift: () => send('touchEnd'),
    interrupt: () => send('touchCancel'),
  };
}

const watchRow = (page: Page, title: string) => item(page, title).evaluate(async (row) => {
  const start = row.getBoundingClientRect().top;
  const until = performance.now() + 1200;
  let most = 0;
  while (performance.now() < until) {
    await new Promise(requestAnimationFrame);
    most = Math.max(most, Math.abs(row.getBoundingClientRect().top - start));
  }
  return most;
});

const slid = (page: Page, title: string) => item(page, title).evaluate((row) => Math.round(row.querySelector('.agenda-open')!.getBoundingClientRect().left - row.getBoundingClientRect().left - row.querySelector('.edge')!.getBoundingClientRect().width));

const watchSlideHome = (page: Page, title: string) => item(page, title).evaluate(async (row) => {
  const open = row.querySelector('.agenda-open')!;
  const start = open.getBoundingClientRect().left;
  const homeward: boolean[] = [];
  const until = performance.now() + 1200;
  while (performance.now() < until) {
    await new Promise(requestAnimationFrame);
    if (open.getBoundingClientRect().left < start - 1) homeward.push(row.classList.contains('done'));
  }
  return homeward;
});

test('swipe to done: holding far enough shows it done, backing off takes that back, and nothing saves until you let go', async ({ page }) => {
  const row = item(page, SHORT);
  const touch = await finger(page, SHORT);
  await touch.to(0.3);
  await expect(row).not.toHaveClass(/armed/);
  expect(await slid(page, SHORT)).toBeGreaterThan(40);
  await expect(row.locator('.swipe-space')).toHaveText('Done');
  await proofShot(page, 'swipe-1-started');
  await touch.to(0.7);
  await expect(row).toHaveClass(/armed/);
  await proofShot(page, 'swipe-2-far-enough');
  await touch.to(0.25);
  await expect(row).not.toHaveClass(/armed/);
  await touch.lift();
  await expect(row).not.toHaveClass(/swiping/);
  await expect(row).not.toHaveClass(/done/);
  expect(await slid(page, SHORT)).toBe(0);
  expect(await isDone(SHORT)).toBe(false);
});

test('swipe to done: it is done as soon as you let go, before the server answers, and a second swipe undoes it', async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  await page.route('**/rest/v1/coursework?id=*', async (r) => {
    if (r.request().method() === 'PATCH') await held;
    await r.continue();
  });
  for (const title of [SHORT, LONG]) {
    const touch = await finger(page, title);
    await touch.to(0.7);
    if (title === LONG) await proofShot(page, 'swipe-3-long-title');
    const homeward = watchSlideHome(page, title);
    await touch.lift();
    await expect(item(page, title)).toHaveClass(/done/, { timeout: 1000 });
    expect((await homeward).length).toBeGreaterThan(3);
    expect(await homeward).not.toContain(false);
    expect(await slid(page, title)).toBe(0);
    await expect(item(page, title)).not.toHaveClass(/striking/);
  }
  expect(await isDone(SHORT)).toBe(false);
  answer();
  await expect.poll(() => isDone(SHORT)).toBe(true);
  await expect.poll(() => isDone(LONG)).toBe(true);
  await page.waitForTimeout(600);
  await proofShot(page, 'swipe-4-done');
  await expect(item(page, SHORT)).toHaveClass(/done/);
  const rows = page.locator('.agenda-item', { hasText: 'E2E swipe' });
  await expect(rows.first()).toContainText(SHORT);

  const back = await finger(page, SHORT);
  await back.to(0.4);
  await proofShot(page, 'swipe-5-undoing');
  await back.to(0.7);
  await back.lift();
  await expect(item(page, SHORT)).not.toHaveClass(/done/);
  await expect.poll(() => isDone(SHORT)).toBe(false);
  await expect(item(page, SHORT)).not.toHaveClass(/swiping|done/);
});

test('swipe to done: a swipe the system interrupts, or one that can’t be saved, leaves the item not done', async ({ page }) => {
  const interrupted = await finger(page, SHORT);
  await interrupted.to(0.7);
  await interrupted.interrupt();
  await expect(item(page, SHORT)).not.toHaveClass(/swiping|done/);
  expect(await isDone(SHORT)).toBe(false);

  await page.route('**/rest/v1/coursework?id=*', (r) => (r.request().method() === 'PATCH' ? r.fulfill({ status: 500, json: { message: 'no' } }) : r.continue()));
  const failed = await finger(page, SHORT);
  await failed.to(0.7);
  await failed.lift();
  await expect(page.locator('.toast', { hasText: `Couldn’t mark ${SHORT} done` })).toBeVisible();
  await expect(item(page, SHORT)).not.toHaveClass(/swiping|done/);
});

test('swipe to done: trying again right after a short swipe marks it, and never turns the page', async ({ page }) => {
  const day = await page.locator('.cal-h1').innerText();
  const short = await finger(page, SHORT);
  await short.to(0.3);
  const again = await finger(page, SHORT, short);
  await again.to(0.7);
  await again.lift();
  await expect(item(page, SHORT)).toHaveClass(/done/);
  await expect(page.locator('.cal-h1')).toHaveText(day);
  await expect.poll(() => isDone(SHORT)).toBe(true);
});

test('swipe to done: the item opened before its save lands already says it is done', async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  await page.route('**/rest/v1/coursework?id=*', async (r) => {
    if (r.request().method() === 'PATCH') await held;
    await r.continue();
  });
  const touch = await finger(page, SHORT);
  await touch.to(0.7);
  await touch.lift();
  await item(page, SHORT).locator('.agenda-open').click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Mark not done' })).toBeVisible();
  answer();
  await expect.poll(() => isDone(SHORT)).toBe(true);
});

test('swipe to done: a second finger tapping the row neither marks it nor ends the swipe', async ({ page }) => {
  const send = (type: 'touchstart' | 'touchmove' | 'touchend', changed: number, down: Record<number, number>) =>
    item(page, SHORT).evaluate((row, [type, changed, down]) => {
      const { left, top } = row.getBoundingClientRect();
      const at = (id: number, x: number) => new Touch({ identifier: id, target: row, clientX: left + x, clientY: top + 24 });
      const touches = Object.entries(down).map(([id, x]) => at(Number(id), x));
      row.dispatchEvent(new TouchEvent(type, { bubbles: true, touches, changedTouches: [touches.find((t) => t.identifier === changed) ?? at(changed, 0)] }));
    }, [type, changed, down] as const);
  await send('touchstart', 1, { 1: 40 });
  await send('touchmove', 1, { 1: 60 });
  await send('touchmove', 1, { 1: 180 });
  await expect(item(page, SHORT)).toHaveClass(/armed/);
  await send('touchstart', 2, { 1: 180, 2: 300 });
  await send('touchend', 2, { 1: 180 });
  await expect(item(page, SHORT)).toHaveClass(/armed/);
  await send('touchmove', 1, { 1: 70 });
  await expect(item(page, SHORT)).not.toHaveClass(/armed/);
  await send('touchmove', 1, { 1: 180 });
  await send('touchend', 1, {});
  await expect.poll(() => isDone(SHORT)).toBe(true);
});

test('swipe to done on a tablet: undoing one leaves the page where it was, with Due soon in the sidebar', async ({ page }) => {
  await service.from('coursework').update({ is_completed: true }).eq('user_id', DEV_USER_ID).eq('title', SHORT);
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`/?view=week&date=${addDays(todayIn(NY), 1)}`);
  await expect(item(page, SHORT)).toHaveClass(/done/);
  await page.addStyleTag({ content: 'body { min-height: 3000px; }' });
  const due = page.getByRole('region', { name: 'Due soon' }).getByRole('button', { name: SHORT });
  const touch = await finger(page, SHORT);
  await touch.to(0.7);
  const top = await page.evaluate(() => scrollY);
  await touch.lift();
  await expect(due).toHaveCount(1);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => scrollY)).toBe(top);
});

test('swipe to done works with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const touch = await finger(page, SHORT);
  await touch.to(0.7);
  await expect(item(page, SHORT)).toHaveClass(/armed/);
  await touch.lift();
  await expect(item(page, SHORT)).toHaveClass(/done/);
  await expect.poll(() => isDone(SHORT)).toBe(true);
});

test('swipe to done in the month view: Due soon lets go of it at the same moment and the list stays put', async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  await page.route('**/rest/v1/coursework?id=*', async (r) => {
    if (r.request().method() === 'PATCH') await held;
    await r.continue();
  });
  await service.from('profiles').update({ theme: 'dark' }).eq('user_id', DEV_USER_ID);
  await page.goto(`/?view=month&date=${addDays(todayIn(NY), 1)}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const due = page.getByRole('region', { name: 'Due soon' }).getByRole('button', { name: SHORT });
  await expect(due).toBeVisible();
  const touch = await finger(page, SHORT);
  await touch.to(0.35);
  await proofShot(page, 'swipe-dark-1-started');
  await touch.to(0.7);
  await proofShot(page, 'swipe-dark-2-far-enough');
  const doneMoved = watchRow(page, SHORT);
  await touch.lift();
  await expect(due).toHaveCount(0, { timeout: 1000 });
  await expect(item(page, SHORT)).toHaveClass(/done/);
  answer();
  await expect.poll(() => isDone(SHORT)).toBe(true);
  expect(await doneMoved).toBeLessThan(1);

  const back = await finger(page, SHORT);
  await back.to(0.35);
  await proofShot(page, 'swipe-dark-3-undoing');
  await back.to(0.7);
  const undoneMoved = watchRow(page, SHORT);
  await back.lift();
  await expect(due).toBeVisible();
  expect(await undoneMoved).toBeLessThan(1);
});
