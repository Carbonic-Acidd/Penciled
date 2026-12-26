import { expect, test } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { atRest, cleanWork, CS_ID, DEV_USER_ID, MATH_ID, NY, openAddSheet, phone, proofShot, service, signIn, startClean, TITLE, WORK } from './helpers';

const EARLIER = 'E2E earlier term';
const clean = async () => {
  await cleanWork();
  await service.from('semesters').delete().eq('user_id', DEV_USER_ID).eq('name', EARLIER);
  await service.from('profiles').update({ theme: 'light', hidden_types: [] }).eq('user_id', DEV_USER_ID);
};

test.beforeEach(startClean);
test.beforeEach(clean);
test.afterEach(clean);

const today = todayIn(NY);
const heavyWeek = addDays(today, 7 * 4 - weekdayOf(today));
const work = (class_id: string, kind: string, name: string, date: string, is_completed = false) => ({
  user_id: DEV_USER_ID, class_id, kind, title: `${WORK} ${name}`, due_at: zonedToUtc(date, '23:59', NY).toISOString(), source: 'manual', is_completed,
});

test('the semester view shows every week, flags the heavy one and opens it', async ({ page }) => {
  const inserted = await service.from('coursework').insert([
    work(CS_ID, 'exam', 'Midterm 1', addDays(heavyWeek, 1)),
    work(MATH_ID, 'exam', 'Midterm 2', addDays(heavyWeek, 3)),
    work(CS_ID, 'project', 'Game', addDays(heavyWeek, 6)),
    work(MATH_ID, 'quiz', 'Quiz 1', addDays(heavyWeek, 6)),
    work(MATH_ID, 'assignment', 'Problem set', addDays(heavyWeek, -10), true),
    work(CS_ID, 'assignment', 'Homework', addDays(heavyWeek, 9)),
    work(CS_ID, 'quiz', 'Quiz 2', addDays(today, 0)),
  ]);
  expect(inserted.error).toBeNull();
  const earlier = await service.from('semesters').insert({ user_id: DEV_USER_ID, name: EARLIER, start_date: addDays(today, -220), end_date: addDays(today, -120), is_archived: true });
  expect(earlier.error).toBeNull();

  await signIn(page);
  await page.getByRole('button', { name: 'Semester', exact: true }).click();
  await expect(page).toHaveURL(/view=semester/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Current semester');
  const heavy = page.getByRole('button', { name: /heavy week/ });
  await expect(heavy).toHaveCount(1);
  await expect(heavy).toHaveAccessibleName(/^Week of .+, 4 due, 2 exams: .*Midterm 1, .*Midterm 2, heavy week$/);
  await expect(heavy).toContainText('Midterm 1');
  await expect(heavy.getByText(`${WORK} Game`)).toHaveCount(phone(page) ? 0 : 1);
  await expect(heavy.locator('.diamond')).toHaveCount(3);
  await expect(heavy.locator('.dot')).toHaveCount(1);
  await expect(page.locator('.sem-week.now')).toHaveAccessibleName(/this week$/);
  await expect(page.locator('.sem-week .dot.done')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Today', exact: true })).toHaveCount(0);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  for (const row of await page.locator('.sem-week').all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await heavy.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await proofShot(page, 'semester');
  await page.evaluate(() => window.scrollTo(0, 0));

  if (phone(page)) {
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 700 });
    await atRest(page);
    expect(await overflow()).toBeLessThanOrEqual(0);
    const tops = await page.locator('.cal-nav > :not(.spacer)').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)));
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2);
    if (process.env.PROOF_DIR) await page.screenshot({ path: `${process.env.PROOF_DIR}/semester-320.png` });
    await page.setViewportSize(size);
  }

  await service.from('profiles').update({ theme: 'dark' }).eq('user_id', DEV_USER_ID);
  await page.reload();
  await expect(page.locator('html[data-theme="dark"]')).toHaveCount(1);
  await expect(heavy).toHaveCount(1);
  await heavy.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await proofShot(page, 'semester-dark');

  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(EARLIER);
  await expect(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /nothing due/ }).first()).toBeVisible();
  await proofShot(page, 'semester-earlier');
  if (phone(page)) {
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 700 });
    await atRest(page);
    expect(await overflow()).toBeLessThanOrEqual(0);
    if (process.env.PROOF_DIR) await page.screenshot({ path: `${process.env.PROOF_DIR}/semester-earlier-320.png` });
    await page.setViewportSize(size);
  }
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Current semester');

  await heavy.click();
  await expect(page).toHaveURL(new RegExp(`view=week&date=${heavyWeek}`));
  if (!phone(page)) {
    await page.keyboard.press('s');
    await expect(page).toHaveURL(/view=semester/);
    const entries = await page.evaluate(() => history.length);
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
    await page.keyboard.press('ArrowRight');
    expect(await page.evaluate(() => history.length)).toBe(entries);
  }
});

test('marking work done from the semester view takes it off that week', async ({ page }) => {
  const { data, error } = await service.from('coursework').insert(work(CS_ID, 'exam', 'Midterm 1', today)).select('id').single();
  expect(error).toBeNull();
  await signIn(page);
  await page.goto(`/?view=semester&date=${today}`);
  const now = page.locator('.sem-week.now');
  await expect(now).toHaveAccessibleName(/exams?: .*Midterm 1/);
  await expect(now).toBeInViewport({ ratio: 1 });
  await page.goto(`/?view=semester&date=${today}&open=coursework:${data!.id}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(now).not.toHaveAccessibleName(/Midterm 1/);
  await expect(now.locator(`.diamond.done[data-item-id="${data!.id}"]`)).toHaveCount(1);
  expect((await service.from('coursework').select('is_completed').eq('id', data!.id).single()).data).toEqual({ is_completed: true });
});

test('with no semester the semester view points to Classes', async ({ page }) => {
  await signIn(page);
  await page.route('**/rest/v1/semesters*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/classes*', (route) => route.request().method() === 'HEAD' ? route.fulfill({ status: 200, headers: { 'content-range': '*/0', 'access-control-expose-headers': 'content-range' } }) : route.fallback());
  await page.goto('/?view=semester');
  await expect(page.getByRole('heading', { name: 'Start with your classes' })).toBeVisible();
  await proofShot(page, 'semester-empty');
});

test('hidden types stay out of the semester view', async ({ page }) => {
  await service.from('coursework').insert([work(CS_ID, 'exam', 'Midterm 1', addDays(today, 1)), work(CS_ID, 'quiz', 'Quiz 1', addDays(today, 1))]);
  await service.from('profiles').update({ hidden_types: ['quiz'] }).eq('user_id', DEV_USER_ID);
  await signIn(page);
  await page.goto('/?view=semester');
  const row = page.locator('.sem-week', { hasText: 'Midterm 1' });
  await expect(row.locator('[data-item-id]').first()).toBeVisible();
  const quiz = await service.from('coursework').select('id').eq('title', `${WORK} Quiz 1`).eq('user_id', DEV_USER_ID).single();
  await expect(page.locator(`.sem [data-item-id="${quiz.data!.id}"]`)).toHaveCount(0);
});

test('an event added from the semester view opens on the month, where it shows', async ({ page }) => {
  await signIn(page);
  await page.goto('/?view=semester');
  await expect(page.locator('.sem-week.now')).toBeVisible();
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill(`${TITLE} lunch tomorrow noon`);
  await page.getByLabel('Quick add').press('Enter');
  await expect(page).toHaveURL(new RegExp(`view=month&date=${addDays(today, 1)}`));
  await expect(page.locator('.toast', { hasText: TITLE })).toBeVisible();
});

test('the calendar header fits between phone and laptop with the semester view', async ({ page }) => {
  test.skip(phone(page), 'widths are set here');
  await signIn(page);
  for (const width of [360, 768, 820, 1024, 1060, 1100]) {
    await page.setViewportSize({ width, height: 820 });
    for (const view of ['month', 'semester']) {
      await page.goto(`/?view=${view}&date=2026-10-15`);
      await expect(page.locator('.cal-nav')).toBeVisible();
      await atRest(page);
      const fits = await page.evaluate(() => {
        const title = document.querySelector('.cal-h1')!;
        const text = document.createRange();
        text.selectNodeContents(title);
        const a = text.getBoundingClientRect();
        const hit = [...document.querySelectorAll('.cal-nav, .cal-tools')].some((el) => {
          const b = el.getBoundingClientRect();
          return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
        });
        return { wide: document.documentElement.scrollWidth <= innerWidth, hit };
      });
      if (width === 820) await proofShot(page, `semester-header-820-${view}`);
      expect({ width, view, ...fits }).toEqual({ width, view, wide: true, hit: false });
    }
  }
});
