import { expect, test, type Page } from '@playwright/test';
import { atRest, phone, proofShot, signIn } from './helpers';

const TABS = ['Calendar', 'Classes', 'Inbox', 'Settings'] as const;
type Tab = (typeof TABS)[number];

const tab = (page: Page, name: Tab) => page.locator('.tabbar .tab').nth(TABS.indexOf(name));
const middle = async (page: Page, name: Tab) => {
  const box = (await tab(page, name).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const pillOn = (page: Page) => page.locator('.tab-marker').evaluate((el) => {
  const box = el.getBoundingClientRect();
  const [, right, , left = right] = getComputedStyle(el).clipPath.match(/-?[\d.]+(?=%|px)/g)!.map((edge) => Number(edge) / 100);
  return { x: box.x + (box.width * (left + 1 - right)) / 2, tabsWide: (1 - left - right) * 4 };
});
const markerX = async (page: Page) => (await pillOn(page)).x;

async function expectMarkerOn(page: Page, name: Tab) {
  await expect(tab(page, name)).toHaveAttribute('aria-current', 'page');
  await atRest(page);
  expect(Math.abs((await markerX(page)) - (await middle(page, name)).x)).toBeLessThan(1.5);
}

const slideTo = (page: Page, ms: number) => page.locator('.tab-marker').evaluate((el, at) => {
  const slide = el.getAnimations().find((a) => a instanceof CSSTransition && a.transitionProperty === 'clip-path');
  slide?.pause();
  if (slide) slide.currentTime = at;
}, ms);

async function tapAndPauseAt(page: Page, name: Tab, ms: number) {
  const before = await markerX(page);
  await tab(page, name).evaluate(async (el: HTMLElement) => {
    el.click();
    await new Promise(requestAnimationFrame);
    document.querySelector('.tab-marker')!.getAnimations().forEach((a) => a.pause());
  });
  await slideTo(page, 0);
  const start = await markerX(page);
  await slideTo(page, ms);
  return { before, start, midway: await markerX(page), current: await tab(page, name).getAttribute('aria-current') };
}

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

  test('the pill keeps its size on the way, and its dark icons and labels sit exactly over the ones it covers', async ({ page }) => {
    await tapAndPauseAt(page, 'Settings', 80);
    expect((await pillOn(page)).tabsWide).toBeCloseTo(1, 2);
    await page.locator('.tab-marker').evaluate((el) => el.getAnimations().forEach((a) => a.play()));
    await expectMarkerOn(page, 'Settings');
    expect((await pillOn(page)).tabsWide).toBeCloseTo(1, 2);

    const apart = await page.locator('.tabbar').evaluate((bar) => {
      const middles = (selector: string) => [...bar.querySelectorAll(selector)].map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x + width / 2, y + height / 2];
      });
      const under = middles('.tab .icon, .tab > span:last-child');
      const over = middles('.tab-marker .icon, .tab-face > span:last-child');
      return { count: [under.length, over.length], most: Math.max(...under.flatMap(([x, y], i) => [Math.abs(x - over[i][0]), Math.abs(y - over[i][1])])) };
    });
    expect(apart.count).toEqual([8, 8]);
    expect(apart.most).toBeLessThan(0.5);
    await expect(page.locator('.tab-marker')).toHaveAttribute('aria-hidden', 'true');
  });

  test('the focus ring of a tab beside the pill is drawn over the pill, and the open tab stays under it', async ({ page }) => {
    await tab(page, 'Inbox').focus();
    await page.keyboard.press('Shift+Tab');
    await expect(tab(page, 'Classes')).toBeFocused();
    await expect(tab(page, 'Classes')).toHaveCSS('z-index', '1');
    await page.keyboard.press('Shift+Tab');
    await expect(tab(page, 'Calendar')).toBeFocused();
    await expect(tab(page, 'Calendar')).toHaveCSS('z-index', 'auto');
  });

  test('the icon dips under the finger on the open tab too, where the pill covers it', async ({ page }) => {
    const calendar = await middle(page, 'Calendar');
    const dip = (nth: number) => page.locator('.tab-face .icon-wrap').nth(nth).evaluate((el) => Number(getComputedStyle(el).scale));
    await page.mouse.move(calendar.x, calendar.y);
    await page.mouse.down();
    await expect.poll(() => dip(0), { intervals: [10] }).toBeLessThan(0.95);
    expect(await page.locator('.tab-face .icon-wrap').nth(1).evaluate((el) => getComputedStyle(el).scale)).toBe('none');
    await page.mouse.up();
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

  test('high contrast mode fills the open tab with the highlight color', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    const [pill, bar] = await Promise.all(['.tab-marker', '.tabbar'].map((s) => page.locator(s).evaluate((el) => getComputedStyle(el).backgroundColor)));
    expect(pill).not.toBe(bar);
    const highlight = await page.evaluate(() => {
      const swatch = document.body.appendChild(document.createElement('i'));
      swatch.style.cssText = 'forced-color-adjust: none; background: Highlight';
      const color = getComputedStyle(swatch).backgroundColor;
      swatch.remove();
      return color;
    });
    expect(pill).toBe(highlight);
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
