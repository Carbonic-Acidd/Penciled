import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { atRest, cleanWork, DEV_USER_ID, firstClassId, MATH_ID, NY, proofShot, service, signIn, startClean, TITLE, WORK } from './helpers';

test.skip(({ viewport }) => (viewport?.width ?? 0) < 760, 'phones have no Shift key and no hour grid');
test.beforeEach(startClean);
test.afterEach(async () => {
  await startClean();
  await cleanWork();
});

const at = (date: string, time: string) => zonedToUtc(date, time, NY).toISOString();
const ghost = (page: Page) => page.locator('.hg-ghost, .carried');
const block = (page: Page, title: string) => page.locator('.hg-block:not(.hg-ghost), .chip:not(.carried), .hg-span:not(.hg-ghost)', { hasText: title });
const toast = (page: Page) => page.locator('.toast');
const heard = (page: Page) => page.locator('body > .sr-only[aria-live=polite]');

async function addEvent(title: string, date: string, time: string, extra: object = {}) {
  await service.from('events').insert({ user_id: DEV_USER_ID, title, starts_at: at(date, time), duration_minutes: 90, ...extra }).throwOnError();
}

async function storedEvent(title: string) {
  const { data } = await service.from('events').select('starts_at, duration_minutes').eq('user_id', DEV_USER_ID).eq('title', title).single();
  return data && [new Date(data.starts_at).toISOString(), data.duration_minutes];
}

async function open(page: Page, view: string, date: string, title: string) {
  const saves: string[] = [];
  page.on('request', (r) => r.method() === 'PATCH' && saves.push(r.url()));
  await signIn(page);
  await page.goto(`/?view=${view}&date=${date}`);
  await expect(block(page, title).first()).toBeVisible();
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
  await atRest(page);
  await block(page, title).first().focus();
  return saves;
}

async function carry(page: Page, ...arrows: string[]) {
  await page.keyboard.down('Shift');
  for (const arrow of arrows) await page.keyboard.press(`Arrow${arrow}`);
}

test('Shift and the arrows carry an event across the week, and letting go saves it once with Undo', async ({ page }) => {
  await addEvent(TITLE, '2031-03-06', '15:00');
  const saves = await open(page, 'week', '2031-03-06', TITLE);
  const column = (n: number) => page.locator('.hg-col').nth(n);

  await test.step('carrying shows the new time and saves nothing', async () => {
    await carry(page, 'Down');
    await expect(heard(page)).toHaveText(`Moving ${TITLE}. Thu, Mar 6, 3:15pm. Let go of Shift to drop it, or press Escape to put it back.`);
    await carry(page, 'Down', 'Right');
    await expect(column(5).locator('.hg-ghost')).toContainText('3:30pm');
    await expect(ghost(page)).toHaveAttribute('aria-hidden', 'true');
    await expect(heard(page)).toHaveText('Fri, Mar 7, 3:30pm');
    await proofShot(page, 'carry-week');
    await page.waitForTimeout(300);
    expect(saves).toEqual([]);
  });
  await test.step('Escape puts it back, and letting go after that does nothing', async () => {
    await page.keyboard.press('Escape');
    await expect(ghost(page)).toHaveCount(0);
    await expect(heard(page)).toHaveText('Put back.');
    await page.keyboard.up('Shift');
    await expect(block(page, TITLE)).toBeFocused();
  });
  await test.step('back where it started saves nothing', async () => {
    await carry(page, 'Up', 'Left', 'Right', 'Down');
    await expect(ghost(page)).toContainText('3pm');
    await page.keyboard.up('Shift');
    await expect(ghost(page)).toHaveCount(0);
    await expect(toast(page)).toHaveCount(0);
  });
  await test.step('letting go saves once, and the event keeps focus in its new column', async () => {
    await carry(page, 'Right', 'Down', 'Down');
    await page.keyboard.up('Shift');
    await expect(toast(page)).toContainText('Moved to Fri, Mar 7, 3:30pm');
    await expect(column(5).locator('.hg-block', { hasText: TITLE })).toBeFocused();
    expect(await storedEvent(TITLE)).toEqual([at('2031-03-07', '15:30'), 90]);
    expect(saves).toHaveLength(1);
  });
  await test.step('Undo puts it back, still focused, ready to go again', async () => {
    await page.keyboard.press('Control+z');
    await expect.poll(() => storedEvent(TITLE)).toEqual([at('2031-03-06', '15:00'), 90]);
    await expect(column(4).locator('.hg-block', { hasText: TITLE })).toBeFocused();
    await carry(page, 'Right', 'Right', 'Right', 'Right');
    await expect(column(6).locator('.hg-ghost')).toBeVisible();
    await expect(page.locator('h1')).toHaveText('Mar 2 – 8');
    await page.keyboard.up('Shift');
    await expect.poll(() => storedEvent(TITLE)).toEqual([at('2031-03-08', '15:00'), 90]);
  });
  expect(saves).toHaveLength(3);
  await proofShot(page, 'carry-dropped');
});

test('anything that interrupts a carry puts the item back unsaved', async ({ page }) => {
  await addEvent(TITLE, '2031-03-05', '15:00');
  const saves = await open(page, 'week', '2031-03-05', TITLE);
  const interruptions: [string, () => Promise<unknown>][] = [
    ['the window loses focus', () => page.evaluate(() => window.dispatchEvent(new Event('blur')))],
    ['the page turns', async () => {
      await page.getByRole('button', { name: 'Next' }).evaluate((el: HTMLElement) => el.click());
      await expect(block(page, TITLE)).toHaveCount(0);
      await expect(heard(page)).toHaveText('Put back.');
      await page.keyboard.up('Shift');
      await page.getByRole('button', { name: 'Previous' }).click();
      await atRest(page);
    }],
    ['a click elsewhere', () => page.locator('h1').click()],
    ['focus moves on', () => page.keyboard.press('Tab')],
  ];
  for (const [name, interrupt] of interruptions) {
    await test.step(name, async () => {
      await block(page, TITLE).focus();
      await carry(page, 'Down');
      await expect(ghost(page)).toBeVisible();
      await interrupt();
      await expect(ghost(page)).toHaveCount(0);
      await expect(heard(page)).toHaveText('Put back.');
      await page.keyboard.up('Shift');
    });
  }
  await test.step('the item is deleted somewhere else', async () => {
    await block(page, TITLE).focus();
    await carry(page, 'Down');
    await expect(ghost(page)).toBeVisible();
    await startClean();
    await expect(ghost(page)).toHaveCount(0);
    await expect(heard(page)).toHaveText('Put back.');
    await page.keyboard.up('Shift');
  });
  await page.waitForTimeout(300);
  expect(saves).toEqual([]);
  await expect(toast(page)).toHaveCount(0);
});

test('an item that changes elsewhere while it is carried is put back, and the app stays up', async ({ page }) => {
  await addEvent(`${TITLE} trip`, '2031-03-04', '09:00', { duration_minutes: 2 * 1440 });
  await addEvent(`${TITLE} chess`, '2031-03-05', '15:00');
  const saves = await open(page, 'week', '2031-03-05', `${TITLE} trip`);
  const change = (title: string, to: object) => service.from('events').update(to).eq('user_id', DEV_USER_ID).eq('title', title).throwOnError();

  await test.step('a trip cut down to an hour', async () => {
    await carry(page, 'Right');
    await expect(ghost(page)).toBeVisible();
    await change(`${TITLE} trip`, { duration_minutes: 60 });
    await expect(page.locator('.hg-block', { hasText: 'trip' })).toBeVisible();
    await expect(ghost(page)).toHaveCount(0);
    await expect(heard(page)).toHaveText('Put back.');
    await page.keyboard.up('Shift');
  });
  await test.step('an event made weekly', async () => {
    await block(page, `${TITLE} chess`).focus();
    await carry(page, 'Down');
    await expect(ghost(page)).toBeVisible();
    await change(`${TITLE} chess`, { repeat: 'weekly', weekdays: [3] });
    await expect(block(page, `${TITLE} chess`)).not.toHaveClass(/draggable/);
    await expect(ghost(page)).toHaveCount(0);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    expect(await storedEvent(`${TITLE} chess`)).toEqual([at('2031-03-05', '15:00'), 90]);
  });
  expect(saves).toEqual([]);
});

test.describe('quick moves over a slow connection', () => {
  async function slowly(page: Page) {
    const waiting: { finish: (as?: 'refused') => void }[] = [];
    await page.route('**/rest/v1/events?*', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      const as = await new Promise<'refused' | undefined>((finish) => waiting.push({ finish }));
      return as ? route.fulfill({ status: 500, json: { message: 'no' } }) : route.fallback();
    });
    const finish = async (as?: 'refused') => {
      await expect.poll(() => waiting.length).toBeGreaterThan(0);
      const reloaded = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes('/rest/v1/events?'));
      waiting.shift()!.finish(as);
      await (await reloaded).finished();
      await page.waitForTimeout(100);
    };
    return { finish };
  }
  const tap = async (page: Page) => {
    await carry(page, 'Down');
    await page.keyboard.up('Shift');
  };

  test('three quick moves add up, though a reload in between still has the older time', async ({ page }) => {
    await addEvent(TITLE, '2031-03-05', '15:00');
    await open(page, 'day', '2031-03-05', TITLE);
    const { finish } = await slowly(page);
    await tap(page);
    await tap(page);
    await finish();
    await tap(page);
    await finish();
    await finish();
    await expect.poll(() => storedEvent(TITLE)).toEqual([at('2031-03-05', '15:45'), 90]);
    await expect(block(page, TITLE)).toContainText('3:45pm–5:15pm');

    await expect(toast(page)).toContainText('3:45pm');
    await page.keyboard.press('Control+z');
    await expect(block(page, TITLE)).toContainText('3:30pm–5pm');
    await finish();
    await expect.poll(() => storedEvent(TITLE)).toEqual([at('2031-03-05', '15:30'), 90]);
    await expect(block(page, TITLE)).toBeFocused();
  });

  test('a carry goes on through that reload, and a refused save puts the item back where that move began', async ({ page }) => {
    await addEvent(TITLE, '2031-03-05', '15:00');
    await open(page, 'day', '2031-03-05', TITLE);
    const { finish } = await slowly(page);
    await tap(page);
    await tap(page);
    await carry(page, 'Down');
    await finish();
    await expect(ghost(page)).toContainText('3:45pm');
    await finish();
    await expect(ghost(page)).toContainText('3:45pm');
    await page.keyboard.up('Shift');
    await finish('refused');
    await expect(toast(page)).toContainText(`Couldn’t move ${TITLE}`);
    await expect(block(page, TITLE)).toContainText('3:30pm–5pm');
    expect(await storedEvent(TITLE)).toEqual([at('2031-03-05', '15:30'), 90]);
  });

  test('typical delays: three taps from 3pm save 3:45pm', async ({ page }) => {
    await addEvent(TITLE, '2031-03-05', '15:00');
    await open(page, 'day', '2031-03-05', TITLE);
    await page.route('**/rest/v1/events?*', async (route) => {
      if (route.request().method() === 'PATCH') {
        await page.waitForTimeout(260);
        return route.fallback();
      }
      const response = await route.fetch();
      await page.waitForTimeout(200);
      return route.fulfill({ response });
    });
    await tap(page);
    await page.waitForTimeout(100);
    await tap(page);
    await page.waitForTimeout(410);
    await tap(page);
    await expect.poll(() => storedEvent(TITLE)).toEqual([at('2031-03-05', '15:45'), 90]);
    await page.waitForTimeout(700);
    await expect(block(page, TITLE)).toContainText('3:45pm–5:15pm');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
});

test('month: 11:59pm work is carried over the new year by days and weeks, and keeps its time and focus', async ({ page }) => {
  await cleanWork();
  const { data: work } = await service.from('coursework')
    .insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at: at('2031-12-24', '23:59'), source: 'manual' }).select('id').single();
  const saves = await open(page, 'month', '2031-12-01', WORK);
  await carry(page, 'Down', 'Right');
  const landing = page.locator('.month-cell.landing');
  await expect(landing).toHaveAttribute('data-date', '2032-01-01');
  await expect(landing.locator('.carried')).toHaveText(WORK);
  await expect(heard(page)).toHaveText(/Thu, Jan 1, 11:59pm/);
  await proofShot(page, 'carry-month');
  await page.keyboard.press('ArrowDown');
  await expect(landing).toHaveAttribute('data-date', '2032-01-01');
  await page.keyboard.up('Shift');
  await expect(toast(page)).toContainText('Moved to Thu, Jan 1, 11:59pm');
  await expect(page.locator('.month-cell[data-date="2032-01-01"] .chip', { hasText: WORK })).toBeFocused();
  const { data } = await service.from('coursework').select('due_at').eq('id', work!.id).single();
  expect(new Date(data!.due_at).toISOString()).toBe(at('2032-01-01', '23:59'));
  expect(saves).toHaveLength(1);
});

test('month: a drop into a full day leaves focus on its “more” button', async ({ page }) => {
  await Promise.all(['06:00', '07:00', '08:00', '09:00', '10:00'].map((time, n) => addEvent(`${TITLE} early ${n}`, '2031-07-10', time)));
  await addEvent(`${TITLE} late`, '2031-07-09', '20:00');
  await open(page, 'month', '2031-07-01', `${TITLE} late`);
  await carry(page, 'Right');
  await page.keyboard.up('Shift');
  await expect(page.locator('.month-cell[data-date="2031-07-10"] .more')).toBeFocused();
});

test('hours: 11:59pm work, the hour the clocks skip, and a trip of several days', async ({ page }) => {
  await cleanWork();
  await service.from('coursework')
    .insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at: at('2031-03-10', '23:59'), source: 'manual' }).throwOnError();
  await addEvent(`${TITLE} early`, '2031-03-09', '01:45', { duration_minutes: 60 });
  await addEvent(`${TITLE} trip`, '2031-03-11', '09:00', { duration_minutes: 3 * 1440 });
  await open(page, 'week', '2031-03-09', WORK);

  await carry(page, 'Left');
  await expect(ghost(page)).toBeInViewport();
  const [low, body] = await Promise.all([ghost(page).boundingBox(), page.locator('.hg-body').boundingBox()]);
  expect(low!.y + low!.height).toBeLessThanOrEqual(body!.y + body!.height + 1);
  await page.keyboard.up('Shift');
  await expect(toast(page)).toContainText('Moved to Sun, Mar 9, 11:59pm');
  await expect.poll(async () => new Date((await service.from('coursework').select('due_at').eq('title', WORK).eq('user_id', DEV_USER_ID).single()).data!.due_at).toISOString()).toBe(at('2031-03-09', '23:59'));

  await block(page, `${TITLE} early`).focus();
  await carry(page, 'Down');
  await expect(ghost(page)).toContainText('3am');
  await expect(ghost(page)).toBeInViewport({ ratio: 1 });
  await page.keyboard.up('Shift');
  await expect.poll(() => storedEvent(`${TITLE} early`)).toEqual(['2031-03-09T07:00:00.000Z', 60]);

  await block(page, `${TITLE} trip`).focus();
  await carry(page, 'Right', 'Down');
  await expect(page.locator('.hg-span.hg-ghost')).toContainText('trip');
  await proofShot(page, 'carry-trip');
  await page.keyboard.up('Shift');
  await expect.poll(() => storedEvent(`${TITLE} trip`)).toEqual([at('2031-03-12', '09:00'), 3 * 1440]);
  await expect(block(page, `${TITLE} trip`)).toBeFocused();
});

test('an event taller than the window keeps its name and time in view as it moves', async ({ page }) => {
  await addEvent(TITLE, '2031-03-05', '08:00', { duration_minutes: 15 * 60 });
  await open(page, 'day', '2031-03-05', TITLE);
  await page.locator('.hg').evaluate((el) => void (el.scrollTop = el.scrollHeight));
  await carry(page, 'Up', 'Up', 'Up');
  await expect(ghost(page)).toContainText('7:15am');
  const [time, head] = await Promise.all([ghost(page).locator('.hg-time').boundingBox(), page.locator('.hg-head').boundingBox()]);
  expect(time!.y).toBeGreaterThan(head!.y + head!.height);
  await expect(ghost(page).locator('.hg-time')).toBeInViewport();
  await page.keyboard.press('Escape');
  await page.keyboard.up('Shift');
});

test('classes and weekly events say why they stay, offline says so, and plain keys do what they did', async ({ page, context }) => {
  await addEvent(`${TITLE} weekly`, '2031-03-05', '18:00', { repeat: 'weekly', weekdays: [3] });
  await addEvent(`${TITLE} once`, '2031-03-05', '20:00');
  const saves = await open(page, 'week', '2031-03-05', `${TITLE} weekly`);
  await carry(page, 'Right');
  await page.keyboard.up('Shift');
  await expect(toast(page)).toHaveText(`${TITLE} weekly repeats every week. To move it, open it and choose Edit.`);
  await expect(ghost(page)).toHaveCount(0);
  await expect(block(page, `${TITLE} once`)).toBeVisible();

  await context.setOffline(true);
  await block(page, `${TITLE} once`).focus();
  await carry(page, 'Down');
  await page.keyboard.up('Shift');
  await expect(toast(page)).toContainText('You’re offline');
  await expect(block(page, `${TITLE} once`)).toContainText('8pm–9:30pm');
  await context.setOffline(false);
  expect(saves).toEqual([]);

  await page.locator('h1').click();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page).toHaveURL(/date=2031-03-1/);

  await page.goto(`/?view=week&date=${addDays(todayIn(NY), 7)}`);
  const meeting = page.locator(`.hg-block[data-item-id="${MATH_ID}"]`).first();
  await meeting.focus();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(toast(page)).toContainText('repeats every week');
});
