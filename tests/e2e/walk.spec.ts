import { expect, test, type Page } from '@playwright/test';
import { todayIn, zonedToUtc } from '../../shared/time';
import { atRest, cleanWork, DEV_USER_ID, firstClassId, NY, proofShot, service, signIn, startClean, TITLE, WORK } from './helpers';

const event = (title: string, date: string, time: string, duration_minutes = 60) =>
  ({ user_id: DEV_USER_ID, title: `${TITLE} ${title}`, starts_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes });
const focused = (page: Page, title: string) => expect(page.locator(':focus')).toHaveAccessibleName(new RegExp(`${TITLE} ${title}\\b`));
const nothingFocused = (page: Page) => expect(page.locator('[data-item-key]:focus')).toHaveCount(0);
const press = async (page: Page, ...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
const mark = (page: Page) => page.locator('.walk-mark');

async function open(page: Page, view: string, date: string) {
  await page.goto(`/?view=${view}&date=${date}`);
  await expect(page.getByRole('button', { name: new RegExp(TITLE) }).first()).toBeVisible();
  await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
}

async function markSitsOn(page: Page) {
  await atRest(page);
  const [item, around] = await Promise.all([page.locator(':focus').boundingBox(), mark(page).boundingBox()]);
  expect(around!.x).toBeLessThan(item!.x);
  expect(around!.y).toBeLessThan(item!.y);
  expect(around!.x + around!.width).toBeGreaterThan(item!.x + item!.width);
  expect(around!.y + around!.height).toBeGreaterThan(item!.y + item!.height);
}

test.describe('walking the calendar with the arrow keys', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 760, 'phones have no arrow keys');

  test.beforeEach(async () => {
    await startClean();
    await cleanWork();
  });
  test.afterEach(async () => {
    await startClean();
    await cleanWork();
  });

  test('week: up and down a day, across to the nearest time, and into the next week', async ({ page }) => {
    await service.from('events').insert([
      event('trip', '2031-03-04', '00:00', 2 * 1440), event('early', '2031-03-04', '01:00'), event('gym', '2031-03-04', '09:00'), event('tutor', '2031-03-04', '22:30'),
      event('long lab', '2031-03-06', '10:00', 180), event('short call', '2031-03-06', '10:00'), event('party', '2031-03-06', '21:00'),
      event('brunch', '2031-03-11', '10:00'), event('late film', '2031-03-11', '20:00'),
    ]).throwOnError();
    await signIn(page);
    await open(page, 'week', '2031-03-05');

    await press(page, 'ArrowDown');
    await focused(page, 'trip');
    await press(page, 'ArrowDown');
    await focused(page, 'early');
    const clearOfHeader = async () => {
      const [head, item, grid] = await Promise.all(['.hg-head', ':focus', '.hg'].map((s) => page.locator(s).boundingBox()));
      expect(item!.y).toBeGreaterThan(head!.y + head!.height);
      expect(item!.y + item!.height).toBeLessThan(grid!.y + grid!.height);
    };
    await clearOfHeader();
    await press(page, 'ArrowDown', 'ArrowDown');
    await focused(page, 'tutor');
    await clearOfHeader();
    await markSitsOn(page);
    await press(page, 'ArrowDown');
    await focused(page, 'tutor');
    await press(page, 'ArrowRight');
    await focused(page, 'trip');
    await press(page, 'ArrowRight', 'ArrowDown');
    await focused(page, 'short call');
    await markSitsOn(page);
    await proofShot(page, 'walk-week');
    await press(page, 'ArrowUp');
    await focused(page, 'long lab');
    await press(page, 'ArrowDown', 'ArrowDown', 'ArrowRight');
    await expect(page).toHaveURL(/date=2031-03-12/);
    await focused(page, 'late film');
    await press(page, 'ArrowLeft');
    await focused(page, 'party');
    await press(page, 'ArrowLeft');
    await focused(page, 'trip');
    await expect(page).toHaveURL(/date=2031-03-05/);

    await press(page, 'Escape');
    await nothingFocused(page);
    await expect(mark(page)).toHaveCount(0);
    await press(page, 'ArrowRight');
    await expect(page).toHaveURL(/date=2031-03-12/);
    await press(page, 'ArrowRight');
    await expect(page).toHaveURL(/date=2031-03-19/);
    await nothingFocused(page);
  });

  test('week: the next week’s item is picked once it has loaded, over an empty week', async ({ page }) => {
    await service.from('events').insert([event('gym', '2031-03-06', '09:00'), event('far', '2031-03-18', '09:00')]).throwOnError();
    await signIn(page);
    await open(page, 'week', '2031-03-05');
    let load = () => {};
    const held = new Promise<void>((done) => (load = done));
    await press(page, 'ArrowDown', 'ArrowRight');
    await expect(page).toHaveURL(/date=2031-03-12/);
    await page.waitForLoadState('networkidle');
    await nothingFocused(page);
    await page.route('**/rest/v1/events?select=*', async (route) => {
      await held;
      await route.continue();
    });
    await press(page, 'ArrowRight');
    await expect(page).toHaveURL(/date=2031-03-19/);
    await nothingFocused(page);
    load();
    await focused(page, 'far');
    await markSitsOn(page);
  });

  test('month: down a day and into the row below, across by position, and into the next month', async ({ page }) => {
    await service.from('events').insert([
      ...['09', '10', '11', '12', '13', '14'].map((hour, i) => event(`item ${i}`, '2031-03-04', `${hour}:00`)),
      event('trip', '2031-03-05', '12:00', 2 * 1440), event('concert', '2031-03-12', '19:00'), event('picnic', '2031-04-05', '12:00'), event('exam week', '2031-04-08', '12:00'),
    ]).throwOnError();
    await signIn(page);
    await open(page, 'month', '2031-03-01');

    await press(page, 'ArrowDown', 'ArrowDown');
    await focused(page, 'item 1');
    await markSitsOn(page);
    await proofShot(page, 'walk-month');
    await press(page, 'ArrowDown', 'ArrowDown', 'ArrowDown');
    await expect(page.locator(':focus')).toHaveText('+2 more');
    await markSitsOn(page);
    await press(page, 'ArrowDown');
    await focused(page, 'concert');
    await press(page, 'ArrowUp');
    await expect(page.locator('.month-cell[data-date="2031-03-07"] :focus')).toHaveCount(0);
    await focused(page, 'trip');
    await press(page, 'ArrowRight');
    await expect(page.locator('.month-cell[data-date="2031-03-06"] :focus')).toHaveCount(1);
    await press(page, 'ArrowRight', 'ArrowRight', 'ArrowRight');
    await focused(page, 'picnic');
    await press(page, 'ArrowRight');
    await expect(page).toHaveURL(/date=2031-04-01/);
    await focused(page, 'exam week');
    await press(page, 'ArrowLeft');
    await focused(page, 'picnic');
  });

  test('Enter opens it, X marks it done and not done, and it stays picked through popups and menus', async ({ page }) => {
    const { data: work } = await service.from('coursework')
      .insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at: zonedToUtc('2031-03-05', '15:00', NY).toISOString(), source: 'manual' }).select('id').single().throwOnError();
    await service.from('events').insert([event('gym', '2031-03-05', '09:00'), event('dinner', '2031-03-05', '18:00'), event('tomorrow', '2031-03-06', '15:00')]).throwOnError();
    const isDone = async () => (await service.from('coursework').select('is_completed').eq('id', work!.id).single()).data!.is_completed;
    const picked = page.locator(':focus[data-item-key]', { hasText: WORK });
    await signIn(page);
    for (const view of ['week', 'month']) {
      await open(page, view, '2031-03-05');
      await press(page, 'ArrowDown');
      if (view === 'week') await press(page, 'ArrowDown');
      await expect(picked).toBeVisible();
      await press(page, 'x');
      await expect(picked).toHaveClass(/done/);
      await expect.poll(isDone).toBe(true);
      await proofShot(page, `walk-${view}-done`);
      await press(page, 'x');
      await expect(picked).not.toHaveClass(/done/);
      await expect.poll(isDone).toBe(false);

      await press(page, 'Enter');
      await expect(page.getByRole('dialog')).toBeVisible();
      await press(page, 'ArrowDown', 'x');
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(await isDone()).toBe(false);
      await press(page, 'Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(picked).toBeVisible();
      await expect(mark(page)).toHaveCount(1);
      await press(page, 'Enter');
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(picked).toBeVisible();
      await expect(mark(page)).toHaveCount(1);

      await press(page, 'Shift+F10');
      await expect(page.getByRole('menuitem', { name: 'Mark done' })).toBeFocused();
      await press(page, 'Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(picked).toBeVisible();
      await expect(mark(page)).toHaveCount(1);
      await press(page, 'ArrowRight');
      await focused(page, 'tomorrow');
    }
  });

  test('day: up and down walk, left and right turn the day, starting from what is next today', async ({ page }) => {
    const today = todayIn(NY);
    await page.clock.setFixedTime(zonedToUtc(today, '06:30', NY));
    await service.from('events').insert([event('past', today, '05:00', 30), event('next', today, '07:00', 30), event('after', today, '07:40', 30)]).throwOnError();
    await signIn(page);
    await open(page, 'day', today);
    await press(page, 'ArrowDown');
    await focused(page, 'next');
    await press(page, 'ArrowDown');
    await focused(page, 'after');
    await press(page, 'ArrowUp', 'ArrowUp');
    await focused(page, 'past');
    await proofShot(page, 'walk-day');
    await press(page, 'ArrowRight');
    await expect(page).not.toHaveURL(new RegExp(today));
  });

  test('an item pressed with the mouse leaves left and right turning the page, and one that goes away lets go', async ({ page }) => {
    await service.from('events').insert([event('gym', '2031-03-05', '09:00'), event('dinner', '2031-03-06', '18:00')]).throwOnError();
    await signIn(page);
    await open(page, 'week', '2031-03-05');
    await page.locator('.hg-block', { hasText: 'gym' }).click();
    await press(page, 'Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await focused(page, 'gym');
    await press(page, 'ArrowRight');
    await expect(page).toHaveURL(/date=2031-03-12/);
    await press(page, 'ArrowLeft');
    await expect(page).toHaveURL(/date=2031-03-05/);

    await press(page, 'ArrowDown');
    await focused(page, 'gym');
    await page.getByRole('button', { name: 'Show or hide types' }).focus();
    await press(page, 'Enter', 'ArrowDown');
    await nothingFocused(page);
    await press(page, 'Escape');
    await page.keyboard.press('Shift+Tab');
    await expect(mark(page)).toHaveCount(0);

    await press(page, 'ArrowDown', 'Enter');
    await service.from('events').delete().eq('user_id', DEV_USER_ID).eq('title', `${TITLE} gym`);
    await page.evaluate(() => window.dispatchEvent(new Event('penciled:data-changed')));
    await expect(page.locator('.hg-block', { hasText: 'gym' })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(mark(page)).toHaveCount(0);
    await press(page, 'ArrowDown');
    await focused(page, 'dinner');
    await press(page, 'Tab', 'Shift+Tab');
    await focused(page, 'dinner');
    await expect(mark(page)).toHaveCount(1);
  });

  const arrive = async (page: Page, ...items: ReturnType<typeof event>[]) => {
    await service.from('events').insert(items).throwOnError();
    await page.evaluate(() => window.dispatchEvent(new Event('penciled:data-changed')));
  };

  for (const week of ['empty', 'loading']) {
    test(`typing keeps its focus when an item arrives in the ${week} week walked into`, async ({ page }) => {
      await service.from('events').insert(event('gym', '2031-03-05', '09:00')).throwOnError();
      await signIn(page);
      await open(page, 'week', '2031-03-05');
      await press(page, 'ArrowDown');
      await focused(page, 'gym');
      let load = () => {};
      if (week === 'loading') {
        const held = new Promise<void>((done) => (load = done));
        await page.route('**/rest/v1/events?select=*', async (route) => {
          await held;
          await route.continue();
        });
      }
      await press(page, 'ArrowRight');
      await expect(page).toHaveURL(/date=2031-03-12/);
      if (week === 'empty') await page.waitForLoadState('networkidle');
      await press(page, 'n');
      const field = page.getByLabel('Quick add');
      await expect(field).toBeFocused();
      await page.keyboard.type('Dentist');
      await arrive(page, event('surprise', '2031-03-12', '09:00'));
      load();
      await expect(page.locator('.hg-block', { hasText: 'surprise' })).toHaveCount(1);
      await page.keyboard.type(' at noon');
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('Dentist at noon');
    });
  }

  test('an item that arrives later in an empty week is not picked, and the same arrow carries on', async ({ page }) => {
    await service.from('events').insert([event('gym', '2031-03-05', '09:00'), event('far', '2031-03-19', '09:00')]).throwOnError();
    await signIn(page);
    await open(page, 'week', '2031-03-05');
    await press(page, 'ArrowDown', 'ArrowRight');
    await expect(page).toHaveURL(/date=2031-03-12/);
    await page.waitForLoadState('networkidle');
    await arrive(page, event('surprise', '2031-03-12', '09:00'));
    await expect(page.locator('.hg-block', { hasText: 'surprise' })).toHaveCount(1);
    await nothingFocused(page);
    await press(page, 'ArrowRight');
    await focused(page, 'far');
  });

  test('month: the loop follows its item when only the height of the window changes', async ({ page }) => {
    await service.from('events').insert(event('gym', '2031-03-26', '09:00')).throwOnError();
    await signIn(page);
    await open(page, 'month', '2031-03-01');
    await press(page, 'ArrowDown');
    await markSitsOn(page);
    await page.setViewportSize({ width: 1280, height: 1100 });
    await markSitsOn(page);
  });

  test('focus that moves on without Tab takes the loop off and shows its own outline', async ({ page }) => {
    await service.from('events').insert([event('gym', '2031-03-05', '09:00'), event('dinner', '2031-03-05', '18:00')]).throwOnError();
    await signIn(page);
    await open(page, 'week', '2031-03-05');
    await press(page, 'ArrowDown');
    await page.locator('.hg-block', { hasText: 'dinner' }).focus();
    await expect(mark(page)).toHaveCount(0);
    await expect(page.locator(':focus')).toHaveCSS('outline-style', 'solid');
    await press(page, 'ArrowRight');
    await expect(page).toHaveURL(/date=2031-03-12/);
  });

  test('an item picked in month keeps its time for left and right after switching to week', async ({ page }) => {
    await service.from('events').insert([event('choir', '2031-03-05', '18:00'), event('run', '2031-03-06', '08:00'), event('dance', '2031-03-06', '18:00')]).throwOnError();
    await signIn(page);
    await open(page, 'month', '2031-03-05');
    await press(page, 'ArrowDown');
    await focused(page, 'choir');
    await expect(page.locator('[data-item-key][aria-keyshortcuts="X"]')).toHaveCount(1);
    await press(page, 'w');
    await expect(page.locator('.hg')).toBeVisible();
    await focused(page, 'choir');
    await press(page, 'ArrowRight');
    await focused(page, 'dance');
    await expect(page.locator(':focus')).toHaveAttribute('aria-keyshortcuts', 'X');
    await press(page, 'Escape');
    await expect(page.locator('[data-item-key][aria-keyshortcuts]')).toHaveCount(0);
  });

  test('month: a picked item pushed under “+N more” leaves that picked', async ({ page }) => {
    await service.from('events').insert(event('gym', '2031-03-05', '20:00')).throwOnError();
    await signIn(page);
    await open(page, 'month', '2031-03-05');
    await press(page, 'ArrowDown');
    await arrive(page, ...['09', '10', '11', '12'].map((hour) => event(`at ${hour}`, '2031-03-05', `${hour}:00`)));
    await expect(page.locator(':focus')).toHaveText('+1 more');
    await expect(mark(page)).toHaveCount(1);
  });

  test('up and down still scroll the page when there is nothing to pick', async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1280, height: 480 });
    await page.goto('/?view=week&date=2031-08-06');
    await expect(page.locator('.page:not(.sketching):not(.inking) > .hg')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await press(page, 'ArrowDown');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  });
});
