import { expect, test } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { formatDate } from '../../src/lib/format';
import { DEV_USER_ID, keepSignedIn, NY, phone, proofShot, SEMESTER_ID, service, signIn, signInWithForm, startClean, TITLE, WORK } from './helpers';

test.beforeEach(startClean);

const longDay = (date: string) => formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' });

test('sign in and move around the calendar', async ({ page }) => {
  await signInWithForm(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show or hide types' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload calendar' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page).toHaveURL(/view=week/);
  await page.getByRole('button', { name: 'Day', exact: true }).click();
  await expect(page).toHaveURL(/view=day/);

  await page.getByRole('button', { name: 'Next' }).click();
  const today = page.getByRole('button', { name: 'Today', exact: true });
  await expect(today).toBeVisible();
  await today.click();
  await expect(today).toBeHidden();

  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.locator('.month')).toBeVisible();

  for (const [name, heading] of [['Classes', 'Classes'], [/^Inbox/, 'Inbox'], ['Settings', 'Settings']] as const) {
    await page.getByRole('link', { name }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
  await page.getByRole('link', { name: 'Calendar' }).first().click();
  await expect(page.locator('.month')).toBeVisible();
});

test('turning the calendar: the new period comes in from the way you went, and stays still with reduced motion', async ({ page }) => {
  // Every animate() call is logged with the element's class and its first keyframe.
  await page.addInitScript(() => {
    const log: { cls: string; from: Keyframe; a: Animation }[] = [];
    (window as unknown as { turns: typeof log }).turns = log;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames, options) {
      const a = animate.call(this, frames, options);
      if (Array.isArray(frames)) log.push({ cls: this.className.toString(), from: frames[0] as Keyframe, a });
      return a;
    };
  });
  // Only the turn's own animations, on the grid or week list and the title (the phone agenda below turns too).
  const turns = () => page.evaluate(() => (window as unknown as { turns: { cls: string; from: Keyframe; a: Animation }[] }).turns
    .filter((t) => t.a.id === 'turn' && !/\bagenda\b/.test(t.cls)).map(({ cls, from }) => ({ cls, from })));
  await signIn(page);
  await expect(page.locator('.month .chip, .month .bar').first()).toBeVisible();
  expect(await turns()).toEqual([]); // not on the first draw

  await page.getByRole('button', { name: 'Next' }).click();
  await expect.poll(async () => (await turns()).map((t) => t.from.transform)).toEqual(['translateX(28px)', 'translateX(14px)']);
  // The grid sliding in never makes the screen wider, and the page stops clipping once it's in.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await expect(page.locator('.page.turning')).toHaveCount(0);
  expect((await turns())[0].cls).toMatch(/\bmonth\b/);
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect.poll(async () => (await turns()).slice(2).map((t) => t.from.transform)).toEqual(['translateX(-28px)', 'translateX(-14px)']);
  // Into week view it zooms in.
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect.poll(async () => (await turns()).slice(4).map((t) => t.from.transform)).toEqual(['scale(0.96)', 'translateY(6px)']);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/view=week/);
  await page.waitForTimeout(300);
  expect(await turns()).toHaveLength(6);
});

test('coming back to the current month lands on today, and any other month on its 1st', async ({ page }) => {
  const today = todayIn(NY);
  const month = today.slice(0, 7);
  const nextFirst = `${addDays(`${month}-28`, 7).slice(0, 7)}-01`;
  const previousFirst = `${addDays(`${month}-01`, -1).slice(0, 7)}-01`;
  const shows = async (date: string) => {
    await expect(page).toHaveURL(new RegExp(`view=month&date=${date}$`));
    if (phone(page)) await expect(page.locator('.month-cell.selected')).toHaveAttribute('data-date', date);
  };
  const forward = async () => {
    if (!phone(page)) return page.keyboard.press('ArrowRight');
    const box = (await page.locator('.month').boundingBox())!;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    await send('touchStart', 300);
    for (let x = 270; x >= 90; x -= 30) await send('touchMove', x);
    await send('touchEnd');
    await cdp.detach();
  };

  await signIn(page);
  await page.getByRole('button', { name: 'Previous' }).click();
  await shows(previousFirst);
  await proofShot(page, 'month-1-previous');
  await forward();
  await shows(today);
  await proofShot(page, 'month-2-back-on-today');
  await forward();
  await shows(nextFirst);
  await page.getByRole('button', { name: 'Previous' }).click();
  await shows(today);
});

test('laptop: the calendar fills the window without scrolling, and scrolls only when it can’t fit', async ({ page }) => {
  test.skip(phone(page), 'the phone calendar is a list that scrolls');
  const scrolls = () => page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  await signIn(page);
  for (const [view, date, grid] of [['month', '2030-03-01', '.month'], ['month', '2030-02-01', '.month'], ['week', '2030-03-04', '.hg'], ['day', '2030-03-04', '.hg']]) {
    await page.goto(`/?view=${view}&date=${date}`);
    await expect(page.locator(`.page:not(.sketching):not(.inking) > ${grid}`)).toBeVisible();
    expect(await scrolls(), `${view} ${date}`).toBe(0);
    const bottom = await page.locator(grid).evaluate((el) => innerHeight - el.getBoundingClientRect().bottom);
    expect(bottom, `${view} ${date} reaches the bottom`).toBeLessThan(48);
  }
  await proofShot(page, 'day-fits');
  await page.setViewportSize({ width: 1280, height: 480 });
  await expect.poll(scrolls).toBeGreaterThan(0);
});

test('a tab seen before draws at once from the cache, with no loading squiggle', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Classes' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Classes' })).toBeVisible();
  await expect(page.locator('.notebook').first()).toBeVisible();

  // From here on, note any loading state: the squiggle (in the page at once, though CSS shows it after 300ms) or
  // the calendar's sketched-in empty grid.
  await page.evaluate(() => {
    const w = window as unknown as { loadingSeen: string[] };
    w.loadingSeen = [];
    const look = () => document.querySelector('.squiggle, .page.sketching') && w.loadingSeen.push(location.pathname);
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  await page.getByRole('link', { name: 'Calendar' }).first().click();
  await expect(page.locator('.month')).toBeVisible();
  await page.getByRole('link', { name: 'Classes' }).first().click();
  await expect(page.locator('.notebook').first()).toBeVisible();
  await page.getByRole('link', { name: 'Calendar' }).first().click();
  await expect(page.locator('.month')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await page.evaluate(() => (window as unknown as { loadingSeen: string[] }).loadingSeen)).toEqual([]);
});

test('today moves to the new day at midnight while the calendar stays open', async ({ page }) => {
  const today = todayIn(NY);
  await page.clock.install({ time: new Date(zonedToUtc(today, '00:00', NY).getTime() - 60_000) });
  await signIn(page);
  const named = (date: string) => new RegExp(`^${new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' })}, today`);
  const current = page.locator('[aria-current="date"]');
  await expect(current).toHaveAttribute('aria-label', named(addDays(today, -1)));
  await expect(page.locator('.cal-leaf .sr-only')).toHaveText(`Today is ${longDay(addDays(today, -1))}`);
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
  await page.clock.fastForward(90_000);
  await expect(current).toHaveAttribute('aria-label', named(today));
  await expect(page.locator('.cal-leaf .sr-only')).toHaveText(`Today is ${longDay(today)}`);
});

test('month: this month’s past days are crossed off, yesterday’s last, and no other month is', async ({ page }) => {
  const day = (n: number) => `${todayIn(NY).slice(0, 8)}${String(n).padStart(2, '0')}`;
  const crossed = () => page.locator('.month-cell.passed .day-num').evaluateAll((days) => days.map((el) => {
    const slash = getComputedStyle(el, '::after');
    return { day: Number(el.textContent), drawn: slash.maskImage.startsWith('url('), animation: slash.animationName };
  }));
  await signIn(page);
  await keepSignedIn(page);
  await page.clock.setFixedTime(zonedToUtc(day(15), '12:00', NY));
  await page.goto('/');
  await expect(page.locator('.month-cell.passed')).toHaveCount(14);
  expect(await crossed()).toEqual(Array.from({ length: 14 }, (_, i) => ({ day: i + 1, drawn: true, animation: i === 13 ? 'cross-off' : 'none' })));
  await proofShot(page, 'crossed-off');

  for (const [way, days] of [['Next', 0], ['Previous', 14], ['Previous', 0]] as const) {
    await page.getByRole('button', { name: way, exact: true }).click();
    await expect(page.locator('.month-cell.passed')).toHaveCount(days);
  }

  await page.clock.setFixedTime(zonedToUtc(day(1), '12:00', NY));
  await page.goto('/');
  await expect(page.locator('.month-cell.today')).toBeVisible();
  await expect(page.locator('.month-cell.passed')).toHaveCount(0);
});

test('zooming the phone calendar with two fingers never turns the month; one finger still turns it', async ({ page }) => {
  test.skip(!phone(page), 'touch only');
  await signIn(page);
  const heading = page.getByRole('heading', { level: 1 });
  const month = (await heading.textContent())!;
  const cdp = await page.context().newCDPSession(page);
  type Finger = { id: number; x: number; y: number };
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: Finger[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const left = { id: 0, x: 120, y: 300 };
  const right = { id: 1, x: 260, y: 310 };
  const settled = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

  await test.step('a two-finger tap', async () => {
    await touch('touchStart', left);
    await touch('touchStart', left, right);
    await touch('touchEnd', right);
    await touch('touchEnd');
    await settled();
    await expect(heading).toHaveText(month);
  });

  await test.step('one finger', async () => {
    await touch('touchStart', left);
    for (let x = 140; x <= 280; x += 20) await touch('touchMove', { ...left, x });
    await touch('touchEnd');
    await expect(heading).not.toHaveText(month);
    await page.getByRole('button', { name: /^Today,/ }).click();
    await expect(heading).toHaveText(month);
  });

  await test.step('a pinch', async () => {
    await touch('touchStart', left);
    await touch('touchStart', left, right);
    for (let by = 10; by <= 60; by += 10) await touch('touchMove', { ...left, x: 120 - by }, { ...right, x: 260 + by });
    await touch('touchEnd', { ...right, x: 320 });
    await touch('touchEnd');
    await settled();
    expect(await page.evaluate(() => visualViewport!.scale)).toBeGreaterThan(1);
    await expect(heading).toHaveText(month);
    await proofShot(page, 'pinched-month');
  });

  await test.step('one finger dragging the zoomed page around', async () => {
    await touch('touchStart', left);
    for (let x = 140; x <= 280; x += 20) await touch('touchMove', { ...left, x });
    await touch('touchEnd');
    await settled();
    await expect(heading).toHaveText(month);
  });
});

test('a calendar leaf shows today by the month and week, and anywhere else a tap on it goes back to today', async ({ page }) => {
  const wednesday = '2026-09-30';
  const leaf = page.locator('.cal-leaf');
  const words = leaf.locator('[aria-hidden]');
  const back = page.getByRole('button', { name: 'Today, Sep 30', exact: true });
  const pill = page.getByRole('button', { name: 'Today', exact: true });
  const title = page.getByRole('heading', { level: 1 });
  await signIn(page);
  await page.clock.setFixedTime(zonedToUtc(wednesday, '23:59', NY));
  await page.goto('/');
  await expect(title).toHaveText('September 2026');
  await expect(leaf.locator('.sr-only')).toHaveText(`Today is ${longDay(wednesday)}`);
  await expect(words).toHaveText('Wed30');
  await expect(back).toHaveCount(0);
  await proofShot(page, 'leaf-1-month');

  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(title).toHaveText('August 2026');
  await expect(words).toHaveText('Sep30');
  await expect(pill).toHaveCount(0);
  const target = (await back.boundingBox())!;
  expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
  await proofShot(page, 'leaf-2-another-month');
  await back.click();
  await expect(title).toHaveText('September 2026');
  await expect(words).toHaveText('Wed30');

  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(title).toHaveText('Sep 27 – Oct 3');
  await expect(words).toHaveText('Wed30');
  await page.evaluate(() => scrollTo(0, 0));
  await proofShot(page, 'leaf-3-week');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(title).toHaveText('Oct 4 – 10');
  await back.click();
  await expect(title).toHaveText('Sep 27 – Oct 3');

  await page.getByRole('button', { name: 'Day', exact: true }).click();
  await expect(title).toHaveText('Wed, Sep 30');
  await expect(leaf).toHaveCount(0);
  await page.getByRole('button', { name: 'Next' }).click();
  await pill.click();
  await expect(title).toHaveText('Wed, Sep 30');
});

test('the calendar’s header keeps its height and fits its row as the months, weeks and days turn', async ({ page }) => {
  await signIn(page);
  await page.clock.setFixedTime(zonedToUtc('2026-09-30', '12:00', NY));
  if (phone(page)) await page.addInitScript(() => addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('scrollbar-width', 'none')));
  for (const width of phone(page) ? [320, 360, 390] : [760, 1024, 1100, 1180, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    const heights = new Set<number>();
    for (const shown of ['month&date=2026-09-30', 'month&date=2026-08-01', 'month&date=2027-05-01', 'week&date=2026-09-30', 'week&date=2027-05-30', 'week&date=2026-11-30', 'day&date=2026-09-30']) {
      await page.goto(`/?view=${shown}`);
      await expect(page.locator('.cal-leaf')).toHaveCount(shown.startsWith('day') ? 0 : 1);
      const { height, lines, wide, overlaps } = await page.locator('.cal-head').evaluate((head) => {
        const title = head.querySelector('.cal-h1')!;
        const text = document.createRange();
        text.selectNodeContents(title);
        const words = text.getBoundingClientRect();
        const others = [...head.querySelectorAll('.cal-nav, .cal-tools, .cal-leaf')].map((el) => el.getBoundingClientRect());
        return {
          height: head.clientHeight,
          lines: Math.round(title.clientHeight / parseFloat(getComputedStyle(title).lineHeight)),
          wide: document.documentElement.scrollWidth > innerWidth,
          overlaps: others.some((o) => o.left < words.right && o.right > words.left && o.top < words.bottom && o.bottom > words.top),
        };
      });
      heights.add(height);
      expect({ width, shown, lines, wide, overlaps }).toEqual({ width, shown, lines: 1, wide: false, overlaps: false });
    }
    expect([...heights], `header heights at ${width}px`).toHaveLength(1);
  }
});

test('a pasted meeting link or one long word wraps in the calendar list and the Inbox, never widening the page', async ({ page }) => {
  const LINK = 'https://northeastern.zoom.us/j/98765432101?pwd=Qk1sZGh3dHlTbnJ4VmZtR2p1cEFzbEtOa0JhUT09';
  const NAME = `E2E ${'Wide'.repeat(40)}`;
  const day = addDays(todayIn(NY), 1);
  await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME);
  const { data: cls } = await service.from('classes')
    .insert({ user_id: DEV_USER_ID, semester_id: SEMESTER_ID, name: NAME, start_date: day, end_date: day }).select('id').single().throwOnError();
  const spill = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  try {
    await service.from('events').insert({ user_id: DEV_USER_ID, title: TITLE, location: LINK, starts_at: zonedToUtc(day, '16:00', NY).toISOString(), duration_minutes: 60 }).throwOnError();
    await service.from('review_items').insert([
      { user_id: DEV_USER_ID, source: 'syllabus', kind: 'coursework_new', class_id: cls.id, payload: { title: WORK, kind: 'assignment', due_at: zonedToUtc(day, '23:59', NY).toISOString() } },
      { user_id: DEV_USER_ID, source: 'syllabus', kind: 'office_hours', class_id: cls.id, payload: { weekdays: [2], start_time: '13:00', end_time: '14:00', location: LINK } },
    ]).throwOnError();
    await signIn(page);
    for (const view of ['month', 'week', 'day']) {
      await page.goto(`/?view=${view}&date=${day}`);
      const shown = page.locator('.chip, .hg-block, .agenda-item', { hasText: TITLE }).first();
      await shown.scrollIntoViewIfNeeded();
      await expect(shown).toBeVisible();
      await proofShot(page, `long-link-${view}`);
      expect(await spill()).toBeLessThanOrEqual(0);
    }
    await page.goto('/review');
    await expect(page.locator('.review-item', { hasText: WORK }).locator('.class-tag')).toBeVisible();
    await expect(page.locator('.review-when', { hasText: LINK })).toBeVisible();
    await proofShot(page, 'long-name-inbox');
    expect(await spill()).toBeLessThanOrEqual(0);
  } finally {
    await service.from('classes').delete().eq('id', cls.id);
    await startClean();
  }
});
