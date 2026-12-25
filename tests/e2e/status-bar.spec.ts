import { expect, test, type Page } from '@playwright/test';
import { openAddSheet, phone, signIn, startClean } from './helpers';

async function topEdgeColor(page: Page) {
  return page.evaluate(() => {
    const ignore = document.createElement('style');
    ignore.textContent = '* { pointer-events: auto !important; }';
    document.head.append(ignore);
    const hit = document.elementFromPoint(innerWidth / 2, 4);
    ignore.remove();
    return hit?.classList.contains('status-tint') ? getComputedStyle(hit).backgroundColor : `hit ${hit?.className}`;
  });
}

type Frame = { strip: number[]; page: number[]; popup: boolean; nudge: boolean; pending: boolean };

async function watchFrames(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { frames: Frame[]; frameLoop: number };
    const rgba = (css: string) => {
      const n = css.match(/-?[\d.]+(e-?\d+)?/g)!.map(Number);
      return css.startsWith('color(') ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : [n[0], n[1], n[2], n[3] ?? 1];
    };
    const strip = document.querySelector('.status-tint')!;
    const nudge = document.querySelector<HTMLElement>('.status-nudge')!;
    w.frames = [];
    const tick = () => {
      const paper = rgba(getComputedStyle(document.body).backgroundColor);
      const backdrop = document.querySelector('.modal-backdrop');
      let under = paper.slice(0, 3);
      if (backdrop) {
        const style = getComputedStyle(backdrop);
        const dim = rgba(style.backgroundColor);
        const k = dim[3] * Number(style.opacity);
        under = under.map((c, i) => c * (1 - k) + dim[i] * k);
      }
      w.frames.push({ strip: rgba(getComputedStyle(strip).backgroundColor).slice(0, 3), page: under, popup: !!backdrop, nudge: nudge.hidden === true, pending: strip.getAnimations().some((a) => a.pending) });
      w.frameLoop = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(w.frameLoop);
    w.frameLoop = requestAnimationFrame(tick);
  });
}

const frames = (page: Page) => page.evaluate(() => (window as unknown as { frames: Frame[] }).frames);

function expectInStep(seen: Frame[], tolerance = 1.5) {
  const off = seen.filter((f, i) => {
    if (f.pending) return false;
    const ahead = seen[Math.min(i + 2, seen.length - 1)].page;
    return f.strip.some((c, j) => c < Math.min(f.page[j], ahead[j]) - tolerance || c > Math.max(f.page[j], ahead[j]) + tolerance);
  });
  expect(off.map((f) => `strip ${f.strip.map(Math.round)} page ${f.page.map(Math.round)}`)).toEqual([]);
  const last = seen.at(-1)!;
  expect(last.strip.every((c, j) => Math.abs(c - last.page[j]) <= 1.5), `at rest: strip ${last.strip} page ${last.page}`).toBe(true);
}

function expectFollowed(seen: Frame[], n: number) {
  const fading = seen.map((f, i) => ({ f, i })).filter(({ f }) => f.strip[0] > 158 && f.strip[0] < 251);
  expect(fading.length).toBeGreaterThanOrEqual(n);
  for (const { i } of fading.slice(1)) expect(seen[i].nudge, `nudge toggled at frame ${i}`).not.toBe(seen[i - 1].nudge);
}

test.beforeEach(startClean);

test('the status bar is the page color, and dims and undims with a popup, frame by frame', async ({ page }) => {
  await signIn(page);
  const paper = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await topEdgeColor(page)).toBe(paper);

  const above = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => !el.classList.contains('status-tint') && Number(getComputedStyle(el).zIndex) >= 2147483647).length,
  );
  expect(above).toBe(0);
  await expect(page.locator('.status-tint')).toHaveCSS('background-clip', 'text');
  expect((await page.locator('.status-tint').boundingBox())!.height).toBeGreaterThan(12);
  await expect(page.locator('.status-nudge')).toHaveCSS('position', 'fixed');
  await expect(page.locator('.status-nudge')).toHaveCSS('height', '1px');

  await watchFrames(page);
  await page.waitForTimeout(150);
  expect(new Set((await frames(page)).map((f) => f.nudge)).size).toBe(1);

  await openAddSheet(page);
  await page.waitForTimeout(400);
  let seen = await frames(page);
  expectInStep(seen);
  expectFollowed(seen, 4);
  expect(await topEdgeColor(page)).not.toBe(paper);
  const settled = seen.slice(-8).map((f) => f.nudge);
  expect(new Set(settled).size).toBe(1);

  await watchFrames(page);
  await page.locator('.modal .close').click();
  if (phone(page)) {
    await page.waitForTimeout(100);
    const alpha = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.modal-backdrop')!).backgroundColor.match(/[\d.]+/g)![3] ?? 1));
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThan(0.44);
    const starts = await page.evaluate(() =>
      [document.querySelector('.status-tint')!, document.querySelector('.modal-backdrop')!].map((el) => (el.getAnimations().find((a) => (a as CSSTransition).transitionProperty === 'background-color') as CSSTransition | undefined)?.startTime),
    );
    expect(starts[0]).not.toBeUndefined();
    expect(starts[0]).toBe(starts[1]);
  }
  await expect(page.locator('.modal')).toHaveCount(0);
  await page.waitForTimeout(100);
  seen = await frames(page);
  expectInStep(seen);
  if (phone(page)) expectFollowed(seen, 8);
  expect(await topEdgeColor(page)).toBe(paper);

  if (phone(page)) {
    await openAddSheet(page);
    await page.waitForTimeout(400);
    await watchFrames(page);
    await page.locator('.modal .close').click();
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      document.querySelector('.modal-backdrop')!.classList.remove('leaving');
    });
    await page.waitForTimeout(300);
    seen = await frames(page);
    expectInStep(seen, 6);
    expect(seen.at(-1)!.popup).toBe(true);
  }

  const dimmedMatches = await page.evaluate(() => {
    const out: boolean[] = [];
    for (const theme of ['light', 'dark']) {
      document.documentElement.dataset.theme = theme;
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--paper-dimmed)';
      document.body.append(probe);
      const [r, g, b] = getComputedStyle(probe).backgroundColor.match(/[\d.]+/g)!.map(Number);
      const [pr, pg, pb] = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g)!.map(Number);
      probe.remove();
      const mix = (p: number, d: number) => p * 0.56 + d * 0.44;
      out.push(Math.abs(r - mix(pr, 37)) < 1 && Math.abs(g - mix(pg, 37)) < 1 && Math.abs(b - mix(pb, 35)) < 1);
    }
    document.documentElement.dataset.theme = 'light';
    return out;
  });
  expect(dimmedMatches).toEqual([true, true]);
});
