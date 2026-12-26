import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn } from '../../shared/time';
import { NY, phone, proofShot, queryUrl, signIn, startClean } from './helpers';

const today = todayIn(NY);

test.beforeEach(async ({ page }) => {
  test.skip(!phone(page), 'Pulling down is for phones.');
  await startClean();
  await signIn(page);
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
});
test.afterEach(startClean);

async function finger(page: Page, y = 160, x = 195) {
  const cdp = await page.context().newCDPSession(page);
  let at = { x, y };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  await send('touchStart', [at]);
  return {
    async by(dx: number, dy: number) {
      const from = at;
      for (let i = 1; i <= 12; i++) await send('touchMove', [(at = { x: from.x + (dx * i) / 12, y: from.y + (dy * i) / 12 })]);
    },
    lift: () => send('touchEnd', []),
    interrupt: () => send('touchCancel', []),
  };
}

const calendar = (page: Page) => page.locator('.page');
const loads = (page: Page) => {
  const urls: string[] = [];
  page.on('request', (r) => queryUrl('select', 'events').test(r.url()) && urls.push(r.url()));
  return urls;
};
const moved = (page: Page) => calendar(page).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42);

test('pull to refresh: a full pull draws the squiggle, letting go reloads, and the calendar slides back', async ({ page }) => {
  const touch = await finger(page);
  await touch.by(0, 80);
  await expect(calendar(page)).toHaveAttribute('data-pull', 'pulling');
  expect(await moved(page)).toBeGreaterThan(20);
  await touch.by(0, 120);
  await expect(calendar(page)).toHaveAttribute('data-pull', 'ready');
  await proofShot(page, 'pulled');

  let answer = () => {};
  const held = new Promise<void>((go) => (answer = go));
  await page.route(queryUrl('select', 'events'), async (route) => (await held, route.fallback()));
  const asked = loads(page);
  await touch.lift();
  await expect(calendar(page)).toHaveAttribute('data-pull', 'refreshing');
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  await expect(calendar(page)).toHaveAttribute('data-pull', 'refreshing');
  answer();
  await expect(calendar(page)).not.toHaveAttribute('data-pull');
  expect(await moved(page)).toBe(0);
});

test('pull to refresh: the calendar slides back when the reload fails, and when offline', async ({ page, context }) => {
  await page.route(queryUrl('select', 'events'), (route) => route.fulfill({ status: 500, json: { error: 'boom' } }));
  const failing = await finger(page);
  await failing.by(0, 220);
  await failing.lift();
  await expect(page.locator('.page .error')).toBeVisible();
  await expect(calendar(page)).not.toHaveAttribute('data-pull');
  await page.unroute(queryUrl('select', 'events'));

  await context.setOffline(true);
  const offline = await finger(page);
  await offline.by(0, 220);
  await offline.lift();
  await expect(calendar(page)).toHaveAttribute('data-pull', 'refreshing');
  await expect(calendar(page)).not.toHaveAttribute('data-pull', /./, { timeout: 3000 });
});

test('pull to refresh: letting go still works when the item under the finger has gone', async ({ page }) => {
  await calendar(page).evaluate((el) => {
    const row = document.createElement('div');
    row.id = 'leaving';
    row.style.cssText = 'position:absolute;inset:0;z-index:99';
    el.append(row);
  });
  const touch = await finger(page);
  await touch.by(0, 100);
  await expect(calendar(page)).toHaveAttribute('data-pull', 'pulling');
  await page.evaluate(() => document.getElementById('leaving')!.remove());
  await touch.lift();
  await expect(calendar(page)).not.toHaveAttribute('data-pull');
});

test('pull to refresh: a pull from low on an empty day works, and one inside the filter menu does not', async ({ page }) => {
  await page.goto('/?view=day&date=2031-03-01');
  await expect(page.getByText('Nothing planned')).toBeVisible();
  const low = await finger(page, 480);
  await low.by(0, 100);
  await expect(calendar(page)).toHaveAttribute('data-pull', 'pulling');
  await low.lift();
  await expect(calendar(page)).not.toHaveAttribute('data-pull');
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Show or hide types' }).click();
  const box = (await page.getByText('Show on calendar').boundingBox())!;
  const inMenu = await finger(page, box.y + 60, box.x + 20);
  await inMenu.by(0, 100);
  await expect(calendar(page)).not.toHaveAttribute('data-pull');
  await inMenu.lift();
});

test('pull to refresh: a short pull, a sideways swipe, an interrupted pull and a scrolled page reload nothing', async ({ page }) => {
  await page.goto(`/?view=week&date=${today}`);
  await expect(page.locator('.week')).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const asked = loads(page);

  const short = await finger(page);
  await short.by(0, 90);
  await short.lift();
  await expect(calendar(page)).not.toHaveAttribute('data-pull');

  const interrupted = await finger(page);
  await interrupted.by(0, 220);
  await interrupted.interrupt();
  await expect(calendar(page)).not.toHaveAttribute('data-pull');
  expect(asked).toEqual([]);

  await page.evaluate(() => window.scrollTo({ top: 200, behavior: 'instant' }));
  const scrolled = await finger(page);
  await scrolled.by(0, 100);
  await expect(calendar(page)).not.toHaveAttribute('data-pull');
  await scrolled.lift();
  expect(asked).toEqual([]);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const sideways = await finger(page);
  await sideways.by(-150, 40);
  await expect(calendar(page)).not.toHaveAttribute('data-pull');
  await sideways.lift();
  await expect(page).toHaveURL(new RegExp(`date=${addDays(today, 7)}`));
});
