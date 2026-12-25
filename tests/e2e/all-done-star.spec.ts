import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, MATH_ID, item, openAddSheet, phone, proofShot, service, signIn } from './helpers';

const NY = 'America/New_York';
const WORK = 'E2E star essay';
const NOTHING_DUE = 'Nothing due in the next 7 days.';
const CAUGHT_UP = 'All caught up.';

const cleanWork = () => service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', `${WORK}%`).throwOnError();
const addWork = async (title = WORK) => {
  const due_at = zonedToUtc(addDays(todayIn(NY), 1), '23:59', NY).toISOString();
  const { data } = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: MATH_ID, kind: 'assignment', title, due_at, source: 'quick_add' }).select('id').single().throwOnError();
  return data.id;
};

const dueSoon = (page: Page) => page.getByRole('region', { name: 'Due soon' });
const star = (page: Page) => dueSoon(page).locator('.due-star');
const openWork = (page: Page) => dueSoon(page).getByRole('button', { name: new RegExp(WORK) }).click();
const press = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name }).click();

const strokesDrawn = (page: Page) => page.evaluate(() => (window as unknown as { strokes: string[] }).strokes);
const watchStrokes = (page: Page) => page.addInitScript(() => {
  const strokes: string[] = [];
  (window as unknown as { strokes: string[] }).strokes = strokes;
  document.addEventListener('animationstart', (e) => e.animationName.startsWith('star-') && strokes.push(e.animationName));
});

async function expectStill(page: Page) {
  await expect(dueSoon(page)).toContainText(NOTHING_DUE);
  await expect(star(page)).toBeVisible();
  await expect(star(page)).not.toHaveClass(/drawing/);
  expect(await strokesDrawn(page)).toEqual([]);
}

async function expectDrawnOnce(page: Page) {
  await expect(star(page)).toHaveClass(/drawing/);
  await expect(dueSoon(page)).toContainText(CAUGHT_UP);
  await expect(star(page)).not.toHaveClass(/drawing/, { timeout: 4000 });
  await expect(star(page)).toBeVisible();
}

const setTheme = (page: Page, theme: 'light' | 'dark') => page.evaluate((t) => void (document.documentElement.dataset.theme = t), theme);
async function proofInBothThemes(page: Page, name: string) {
  await proofShot(page, `${name}-light`);
  await setTheme(page, 'dark');
  await proofShot(page, `${name}-dark`);
  await setTheme(page, 'light');
}

let putAside: string[] = [];

test.beforeEach(async ({ page }) => {
  await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID).throwOnError();
  await cleanWork();
  const { data } = await service.from('coursework').update({ is_completed: true, completed_at: new Date().toISOString() }).eq('user_id', DEV_USER_ID).eq('is_completed', false).select('id').throwOnError();
  putAside = data.map((w) => w.id);
  await watchStrokes(page);
});

test.afterEach(async () => {
  await cleanWork();
  await service.from('coursework').update({ is_completed: false, completed_at: null }).in('id', putAside).throwOnError();
});

test('finishing the last thing due draws a star once, and it is still there, still, after a reload', async ({ page }) => {
  await addWork();
  await signIn(page);
  await openWork(page);
  await press(page, 'Mark done');
  await expectDrawnOnce(page);
  expect((await strokesDrawn(page)).sort()).toEqual(['star-outline', 'star-shade']);
  await proofInBothThemes(page, 'all-done');

  await page.reload();
  await expectStill(page);
  await proofInBothThemes(page, 'nothing-due');
  await page.getByRole('link', { name: 'Classes' }).first().click();
  await page.getByRole('link', { name: 'Calendar' }).first().click();
  await expectStill(page);

  await page.goto(`/?view=${phone(page) ? 'month' : 'week'}&date=${addDays(todayIn(NY), 1)}`);
  await item(page, WORK).first().click();
  await press(page, 'Mark not done');
  await expect(dueSoon(page).getByRole('button', { name: new RegExp(WORK) })).toBeVisible();
  await expect(star(page)).toHaveCount(0);

  if (phone(page)) {
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await item(page, WORK).evaluate((el) => {
      const { left, top } = el.getBoundingClientRect();
      for (const [type, x] of [['touchstart', 20], ['touchmove', 60], ['touchmove', 150], ['touchend', 150]] as const) {
        const at = [new Touch({ identifier: 1, target: el, clientX: left + x, clientY: top + 20 })];
        el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : at, changedTouches: at }));
      }
    });
  } else {
    await openWork(page);
    await press(page, 'Mark done');
  }
  await expectDrawnOnce(page);
});

test('no star is drawn while something is still due, or when the last thing due is erased or deleted', async ({ page }) => {
  await addWork(`${WORK} erased`);
  await addWork(`${WORK} finished`);
  await signIn(page);
  await dueSoon(page).getByRole('button', { name: /finished/ }).click();
  await press(page, 'Mark done');
  await expect(dueSoon(page).getByRole('listitem')).toHaveCount(1);
  await expect(star(page)).toHaveCount(0);

  await openWork(page);
  await press(page, 'Undo add');
  await expectStill(page);

  const deleted = await addWork(`${WORK} deleted`);
  await page.reload();
  await openWork(page);
  await press(page, 'Edit');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete assignment' }).click();
  await expectStill(page);
  expect((await service.from('coursework').select('id').eq('id', deleted).throwOnError()).data).toEqual([]);
});

test('with reduced motion the star is simply there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await addWork();
  await signIn(page);
  await openWork(page);
  await press(page, 'Mark done');
  await expect(dueSoon(page)).toContainText(CAUGHT_UP);
  for (const stroke of await star(page).locator('path').all()) {
    await expect(stroke).toHaveCSS('stroke-dasharray', 'none');
    await expect(stroke).toHaveCSS('opacity', '1');
  }
  expect(await strokesDrawn(page)).toEqual([]);
});

test('finishing the last thing due from a sentence or the class page draws the star too', async ({ page }) => {
  await addWork();
  await signIn(page);
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill(`finished ${WORK}`);
  await page.getByLabel('Quick add').press('Enter');
  await expectDrawnOnce(page);

  if (phone(page)) return;
  await addWork(`${WORK} two`);
  await page.goto(`/classes/${MATH_ID}`);
  await page.getByRole('main').getByRole('button', { name: new RegExp(`${WORK} two`) }).click();
  await press(page, 'Mark done');
  await expectDrawnOnce(page);
});
