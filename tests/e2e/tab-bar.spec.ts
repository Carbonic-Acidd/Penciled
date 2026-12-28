import { expect, test, type Page } from '@playwright/test';
import { atRest, phone, proofShot, signIn } from './helpers';

const TABS = ['Calendar', 'Classes', 'Inbox', 'Settings'] as const;
type Tab = (typeof TABS)[number];

const tab = (page: Page, name: Tab) => page.locator('.tabbar .tab').nth(TABS.indexOf(name));
const middle = async (page: Page, name: Tab) => {
  const box = (await tab(page, name).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const markerX = (page: Page) => page.locator('.tab-marker').evaluate((el) => {
  const box = el.getBoundingClientRect();
  return box.x + box.width / 2;
});

async function expectMarkerOn(page: Page, name: Tab) {
  await expect(tab(page, name)).toHaveAttribute('aria-current', 'page');
  await atRest(page);
  expect(Math.abs((await markerX(page)) - (await middle(page, name)).x)).toBeLessThan(1.5);
}

const tapAndPauseAt = (page: Page, name: Tab, ms: number) => tab(page, name).evaluate(async (el: HTMLElement, at) => {
  const marker = document.querySelector('.tab-marker')!;
  const x = () => { const box = marker.getBoundingClientRect(); return box.x + box.width / 2; };
  const before = x();
  el.click();
  await new Promise(requestAnimationFrame);
  const slide = marker.getAnimations().find((a) => a instanceof CSSTransition && a.transitionProperty === 'translate');
  slide?.pause();
  if (slide) slide.currentTime = 0;
  const start = x();
  if (slide) slide.currentTime = at;
  const midway = x();
  return { before, start, midway, current: el.getAttribute('aria-current') };
}, ms);

async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', at?: { x: number; y: number }) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  return {
    press: (at: { x: number; y: number }) => send('touchStart', at),
    async slide(from: { x: number; y: number }, to: { x: number; y: number }) {
      for (let i = 1; i <= 10; i++) await send('touchMove', { x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 });
    },
    lift: () => send('touchEnd'),
    cancel: () => send('touchCancel'),
  };
}

const historyLength = (page: Page) => page.evaluate(() => history.length);

test.beforeEach(async ({ page }) => {
  await signIn(page);
  if (phone(page)) await expectMarkerOn(page, 'Calendar');
});

test('laptop: the sidebar is there instead of the tab bar', async ({ page }) => {
  test.skip(phone(page), 'phones have the tab bar');
  await expect(page.locator('.sidebar')).toBeVisible();
  await expect(page.locator('.tabbar')).toBeHidden();
  await proofShot(page, 'tab-bar-none');
});

test.describe('phone', () => {
  test.beforeEach(({ page }) => test.skip(!phone(page), 'laptops have the sidebar instead'));

  test('tapping a tab slides the marker over to it, and a second tap turns it around from where it is', async ({ page }) => {
    await proofShot(page, 'tab-bar-calendar');
    const from = (await middle(page, 'Calendar')).x;
    const to = (await middle(page, 'Settings')).x;

    const away = await tapAndPauseAt(page, 'Settings', 80);
    expect(away.current).toBe('page');
    expect(Math.abs(away.start - away.before)).toBeLessThan(1);
    expect(away.midway - away.before).toBeGreaterThan((to - from) * 0.15);
    expect(away.midway - away.before).toBeLessThan((to - from) * 0.85);

    const turned = await tapAndPauseAt(page, 'Classes', 0);
    expect(Math.abs(turned.start - away.midway)).toBeLessThan(1);
    await page.locator('.tab-marker').evaluate((el) => el.getAnimations().forEach((a) => a.play()));
    await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();
    await expectMarkerOn(page, 'Classes');
    await proofShot(page, 'tab-bar-classes');
  });

  test('the pill stretches on its way and settles back, more for a longer trip', async ({ page }) => {
    const stretchOnTheWayTo = (name: Tab) => tab(page, name).evaluate(async (el: HTMLElement) => {
      const pill = document.querySelector<HTMLElement>('.tab-marker')!;
      const shape = () => { const { width, height } = pill.getBoundingClientRect(); return { width: width / pill.offsetWidth, height: height / pill.offsetHeight }; };
      el.click();
      await new Promise(requestAnimationFrame);
      const stretch = pill.getAnimations().find((a) => !(a instanceof CSSTransition));
      stretch?.pause();
      if (stretch) stretch.currentTime = 110;
      const midway = shape();
      stretch?.finish();
      return { midway, settled: shape() };
    });
    await expect(page.locator('.tabbar .pencil-line')).toHaveCount(0);
    const far = await stretchOnTheWayTo('Settings');
    await expectMarkerOn(page, 'Settings');
    const near = await stretchOnTheWayTo('Inbox');
    await expectMarkerOn(page, 'Inbox');
    expect(far.midway.width).toBeGreaterThan(1.08);
    expect(far.midway.height).toBeLessThan(0.93);
    expect(near.midway.width).toBeGreaterThan(1.03);
    expect(near.midway.width).toBeLessThan(far.midway.width);
    for (const { settled } of [far, near]) {
      expect(settled.width).toBeCloseTo(1, 2);
      expect(settled.height).toBeCloseTo(1, 2);
    }

    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect((await stretchOnTheWayTo('Calendar')).midway.width).toBeCloseTo(1, 2);
  });

  test('the marker follows a finger along the bar and opens the tab it is let go on, once', async ({ page }) => {
    const [calendar, inbox] = [await middle(page, 'Calendar'), await middle(page, 'Inbox')];
    const before = await historyLength(page);
    const touch = await finger(page);
    await touch.press(calendar);
    await touch.slide(calendar, inbox);
    await expect(tab(page, 'Inbox')).toHaveClass(/\blit\b/);
    await expect.poll(async () => Math.abs((await markerX(page)) - inbox.x)).toBeLessThan(2);
    await expect(page).toHaveURL(/\/$/);
    await proofShot(page, 'tab-bar-held');
    await touch.lift();
    await expect(page).toHaveURL(/\/review$/);
    await expectMarkerOn(page, 'Inbox');
    expect(await historyLength(page)).toBe(before + 1);

    await tab(page, 'Settings').tap();
    await expect(page).toHaveURL(/\/settings$/);
    await expectMarkerOn(page, 'Settings');
  });

  test('holding still picks the marker up, and letting go opens the tab under it, once', async ({ page }) => {
    const settings = await middle(page, 'Settings');
    const before = await historyLength(page);
    const touch = await finger(page);
    await touch.press(settings);
    await expect(page.locator('.tabbar')).toHaveClass(/\bheld\b/);
    await touch.lift();
    await expect(page).toHaveURL(/\/settings$/);
    await expectMarkerOn(page, 'Settings');
    expect(await historyLength(page)).toBe(before + 1);
  });

  test('a slide that comes back, leaves the bar or is cancelled puts the marker back', async ({ page }) => {
    const [calendar, inbox] = [await middle(page, 'Calendar'), await middle(page, 'Inbox')];
    const before = await historyLength(page);
    const touch = await finger(page);
    const above = { x: inbox.x, y: inbox.y - 200 };
    const endings = [
      async () => { await touch.slide(inbox, calendar); await touch.lift(); },
      async () => { await touch.slide(inbox, above); await touch.lift(); },
      () => touch.cancel(),
    ];
    for (const end of endings) {
      await touch.press(calendar);
      await touch.slide(calendar, inbox);
      await expect(tab(page, 'Inbox')).toHaveClass(/\blit\b/);
      await end();
      await expect(page.locator('.tabbar')).not.toHaveClass(/\bheld\b/);
      await expectMarkerOn(page, 'Calendar');
    }
    await expect(page).toHaveURL(/\/$/);
    expect(await historyLength(page)).toBe(before);
  });

  test('a tap that drifts sideways on the lit tab still opens it from a page inside it', async ({ page }) => {
    await tab(page, 'Classes').tap();
    await page.locator('a.notebook').first().click();
    await expect(page).toHaveURL(/\/classes\/[0-9a-f-]+$/);
    await expectMarkerOn(page, 'Classes');
    const classes = await middle(page, 'Classes');
    const touch = await finger(page);
    await touch.press(classes);
    await touch.slide(classes, { x: classes.x + 14, y: classes.y });
    await touch.lift();
    await expect(page).toHaveURL(/\/classes$/);
  });

  test('sliding away and back on a page inside a tab stays on that page', async ({ page }) => {
    await tab(page, 'Classes').tap();
    await page.locator('a.notebook').first().click();
    await expect(page).toHaveURL(/\/classes\/[0-9a-f-]+$/);
    await expectMarkerOn(page, 'Classes');
    const inside = page.url();
    const [classes, inbox] = [await middle(page, 'Classes'), await middle(page, 'Inbox')];
    const touch = await finger(page);
    await touch.press(classes);
    await touch.slide(classes, inbox);
    await expect(tab(page, 'Inbox')).toHaveClass(/\blit\b/);
    await touch.slide(inbox, classes);
    await touch.lift();
    await expectMarkerOn(page, 'Classes');
    expect(page.url()).toBe(inside);
  });

  test('a held pill keeps following a finger that moves up before it moves across', async ({ page }) => {
    await tab(page, 'Settings').tap();
    await expectMarkerOn(page, 'Settings');
    const [settings, classes] = [await middle(page, 'Settings'), await middle(page, 'Classes')];
    const raised = { x: settings.x, y: settings.y - 40 };
    const touch = await finger(page);
    await touch.press(settings);
    await expect(page.locator('.tabbar')).toHaveClass(/\bheld\b/);
    await touch.slide(settings, raised);
    await touch.slide(raised, { x: classes.x, y: raised.y });
    await expect(tab(page, 'Classes')).toHaveClass(/\blit\b/);
    await touch.lift();
    await expect(page).toHaveURL(/\/classes$/);
  });

  test('high contrast mode outlines the open tab', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await expect(page.locator('.tab-marker')).toHaveCSS('border-top-width', '2px');
  });

  test('a mouse press that leaves the bar before it is picked up lets go', async ({ page }) => {
    const calendar = await middle(page, 'Calendar');
    const bar = (await page.locator('.tabbar').boundingBox())!;
    await page.mouse.move(calendar.x, bar.y + 3);
    await page.mouse.down();
    await page.mouse.move(calendar.x, bar.y - 4);
    await page.mouse.up();
    await page.waitForTimeout(350);
    await expect(page.locator('.tabbar')).not.toHaveClass(/\bheld\b/);
    await expectMarkerOn(page, 'Calendar');
  });

  test('the marker is already in place after a form, and does not slide with reduced motion', async ({ page }) => {
    await tab(page, 'Classes').tap();
    await page.getByRole('link', { name: 'New class' }).click();
    await expect(page.locator('.tabbar')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('.tabbar')).toBeVisible();
    expect(Math.abs((await markerX(page)) - (await middle(page, 'Classes')).x)).toBeLessThan(1.5);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { before, midway } = await tapAndPauseAt(page, 'Inbox', 1);
    expect(Math.abs(midway - before - ((await middle(page, 'Inbox')).x - (await middle(page, 'Classes')).x))).toBeLessThan(1.5);
  });

  test('the bar fits a 320px phone and keeps every target 44px tall', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    for (const name of TABS) {
      const target = (await tab(page, name).boundingBox())!;
      const label = (await tab(page, name).locator('span').last().boundingBox())!;
      expect(target.height).toBeGreaterThanOrEqual(44);
      expect(label.width).toBeLessThanOrEqual(target.width);
    }
    await expectMarkerOn(page, 'Calendar');
    await tab(page, 'Inbox').focus();
    await page.keyboard.press('Enter');
    await expectMarkerOn(page, 'Inbox');
  });
});
