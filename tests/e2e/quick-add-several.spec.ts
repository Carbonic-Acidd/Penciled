import { expect, test } from '@playwright/test';
import { addDays, todayIn, weekdayOf } from '../../shared/time';
import { DEV_USER_ID, NY, openAddSheet, proofShot, service, signIn, startClean } from './helpers';

test.beforeEach(startClean);

test('quick add: one messy sentence cancels a class for a whole week and adds an event, and Undo takes back one day or all of it', async ({ page }) => {
  const NAME = 'E2E Zylophone Studio';
  const RECITAL = 'Zylophone recital';
  const today = todayIn(NY);
  const sunday = addDays(today, 14 - weekdayOf(today));
  const [monday, wednesday, thursday] = [1, 3, 4].map((d) => addDays(sunday, d));
  const day = Number(wednesday.slice(8));
  const nth = `${day}${[11, 12, 13].includes(day) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th'}`;
  const month = new Date(`${wednesday}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' }).toLowerCase();
  const clean = async () => {
    await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME);
    await service.from('events').delete().eq('user_id', DEV_USER_ID).eq('title', RECITAL);
  };
  await clean();
  const { data: cls, error } = await service.from('classes')
    .insert({ user_id: DEV_USER_ID, semester_id: 'a0000000-0000-0000-0000-000000000001', name: NAME, start_date: addDays(today, -30), end_date: addDays(today, 60) })
    .select('id').single();
  if (error) throw error;
  await service.from('class_patterns').insert({ user_id: DEV_USER_ID, class_id: cls.id, weekdays: [1, 3, 4], start_time: '09:00', end_time: '10:00' });
  const completions = async () => (await service.from('occurrence_completions').select('occurrence_date').eq('class_id', cls.id).order('occurrence_date')).data;
  const recitals = async () => (await service.from('events').select('starts_at').eq('user_id', DEV_USER_ID).eq('title', RECITAL)).data;
  try {
    await signIn(page);
    await page.goto(`/?view=week&date=${wednesday}`);
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(`cancle all my zylophone studio clases for the week of the ${nth} and add zylophone recital ${month} ${day} at 3pm`);
    await proofShot(page, 'several-typed');
    await page.getByLabel('Quick add').press('Enter');

    const toast = page.locator('.toast');
    await expect(toast.locator('.link')).toHaveText(new RegExp(`^Done: ${NAME} .*\\b${Number(thursday.slice(8))} · Added ${RECITAL} .*\\b${day}\\b`));
    expect(await toast.locator('.link').evaluate((el) => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)))).toBeLessThanOrEqual(4);
    await expect(toast.getByRole('listitem')).toHaveCount(0);
    await expect(toast.locator('.toast-note')).toHaveCount(0);
    const undo = toast.locator('.toast-action');
    await undo.focus();
    await expect.poll(() => toast.locator('.link').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await expect.poll(() => toast.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return el.scrollHeight <= el.clientHeight + 1 && box.top >= 0 && box.left >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
    })).toBe(true);
    await expect.poll(completions).toEqual([monday, wednesday, thursday].map((occurrence_date) => ({ occurrence_date })));
    await expect.poll(async () => (await recitals())?.length).toBe(1);
    await expect(page.getByRole('button', { name: new RegExp(`${NAME}.*done`) })).toHaveCount(3);
    await proofShot(page, 'several-done');

    await undo.click();
    await expect(toast).toContainText('Undo which day?');
    await expect(undo).toHaveText('Undo all');
    const days = toast.locator('.undo-day');
    await expect(toast.locator('.sr-only')).toHaveText(/Monday.*Wednesday.*Thursday/);
    await expect(days).toHaveText([monday, wednesday, thursday].map((d) => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekdayOf(d)]} ${Number(d.slice(8))}`));
    expect(await completions()).toHaveLength(3);
    await proofShot(page, 'several-pick-day');

    await days.nth(1).focus();
    await days.nth(1).press('Enter');
    await expect.poll(completions).toEqual([monday, thursday].map((occurrence_date) => ({ occurrence_date })));
    await expect.poll(recitals).toEqual([]);
    await expect(days.nth(1)).toHaveAttribute('aria-disabled', 'true');
    await expect(days.nth(1)).toBeFocused();
    await days.nth(1).dispatchEvent('click');
    expect(await completions()).toHaveLength(2);
    await expect(page.getByRole('button', { name: new RegExp(`${NAME}.*done`) })).toHaveCount(2);
    await proofShot(page, 'several-one-day-undone');

    await undo.click();
    await expect.poll(completions).toEqual([]);
    await expect(toast).toHaveCount(0);
    await expect(page.getByRole('button', { name: new RegExp(`${NAME}.*done`) })).toHaveCount(0);
    await proofShot(page, 'several-undone');

    await page.goto(`/?view=week&date=${wednesday}`);
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(`cancle all my zylophone studio clases for the week of the ${nth}`);
    await page.getByLabel('Quick add').press('Enter');
    await expect.poll(completions).toHaveLength(3);
    await expect(toast.locator('.link')).toBeVisible();
    await page.locator('body').press('ControlOrMeta+z');
    await expect.poll(completions).toEqual([]);
    await expect(toast).toHaveCount(0);

    const refused = 'cancle all my zylophone studio clases';
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(refused);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Say which days');
    await expect(page.getByLabel('Quick add')).toHaveValue(refused);
    await expect.poll(() => page.getByLabel('Quick add').evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([refused.length, refused.length]);
    expect(await completions()).toEqual([]);
    await proofShot(page, 'several-refused');
  } finally {
    await clean();
  }
});

test('a day whose Undo fails comes back to be tried again', async ({ page }) => {
  const NAME = 'E2E dance practice';
  const days = [2, 3].map((n) => addDays(todayIn(NY), n));
  const spoken = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });
  const clean = () => service.from('events').delete().eq('user_id', DEV_USER_ID).ilike('title', NAME);
  const left = async () => (await service.from('events').select('id').eq('user_id', DEV_USER_ID).ilike('title', NAME)).data?.length;
  await clean();
  try {
    await signIn(page);
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(days.map((d) => `add ${NAME} ${spoken(d)} 6pm`).join('; '));
    await page.getByLabel('Quick add').press('Enter');
    const toast = page.locator('.toast');
    await expect(toast.locator('.link')).toHaveText(new RegExp(`^Added ${NAME} .* 6–7pm$`));
    await toast.locator('.toast-action').click();
    const chips = toast.locator('.undo-day');
    await expect(chips).toHaveCount(2);

    await page.route('**/rest/v1/events*', (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 500, json: { message: 'Nope' } }) : route.fallback()));
    await chips.first().focus();
    await chips.first().press('Enter');
    await expect(toast).toContainText('Nope');
    await expect(chips.first()).toHaveAttribute('aria-disabled', 'false');
    await page.unroute('**/rest/v1/events*');

    await chips.nth(1).press('Enter');
    await expect.poll(left).toBe(1);
    await expect(toast).not.toContainText('Nope');
    await chips.first().press('Enter');
    await expect.poll(left).toBe(0);
    await expect(toast).toHaveCount(0);
  } finally {
    await clean();
  }
});
