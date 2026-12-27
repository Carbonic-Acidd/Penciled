import { expect, test, type Page } from '@playwright/test';
import { addDays, dateRange, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { visibleRange } from '../../src/features/calendar/range';
import { DEV_USER_ID, NY, openAddSheet, phone, proofShot, service, signIn, startClean } from './helpers';

test.use({ deviceScaleFactor: process.env.PROOF_DIR ? 2 : 1 });

const today = todayIn(NY);
const nextSunday = addDays(today, 7 - weekdayOf(today));
const [monday, thursday, friday, saturday] = [1, 4, 5, 6].map((days) => addDays(nextSunday, days));
const yesterday = addDays(today, -1);
const nextWeekend = addDays(yesterday, 13 - weekdayOf(yesterday));
const breakStart = addDays(saturday, 9 * 7);
const at = (date: string, time: string) => zonedToUtc(date, time, NY).toISOString();
const spoken = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' }).toLowerCase();
const wholeDays = (from: string, to: string) => ({ starts_at: at(from, '00:00'), ends_at: at(addDays(to, 1), '00:00'), repeat: 'once' });

type Example = { sentence: string; title: string; shot: string; says: string; row: object; day: string; days: string[] };
const EXAMPLES: Example[] = [
  { sentence: 'Im going on a ski trip for every day next week monday until friday', title: 'Ski trip', shot: 'trip', says: ', all day', row: wholeDays(monday, friday), day: thursday, days: dateRange(monday, friday) },
  {
    sentence: 'ski lessons 9 to 11am monday to friday next week', title: 'Ski lessons', shot: 'lessons', says: '9–11am',
    row: { starts_at: at(monday, '09:00'), ends_at: at(monday, '11:00'), repeat: 'weekly', weekdays: [1, 2, 3, 4, 5], repeat_until: friday }, day: monday, days: dateRange(monday, friday),
  },
  { sentence: `career fair all day ${spoken(friday)}`, title: 'Career fair', shot: 'fair', says: ', all day', row: wholeDays(friday, friday), day: friday, days: [friday] },
  { sentence: 'camping all next weekend', title: 'Camping', shot: 'camping', says: ', all day', row: wholeDays(nextWeekend, addDays(nextWeekend, 1)), day: nextWeekend, days: dateRange(nextWeekend, addDays(nextWeekend, 1)) },
  { sentence: `spring break ${spoken(breakStart)} to ${spoken(addDays(breakStart, 8))}`, title: 'Spring break', shot: 'break', says: ', all day', row: wholeDays(breakStart, addDays(breakStart, 8)), day: addDays(breakStart, 4), days: dateRange(breakStart, addDays(breakStart, 8)) },
];

const removeAdded = () => service.from('events').delete().eq('user_id', DEV_USER_ID).in('title', EXAMPLES.map((e) => e.title));
test.beforeEach(async () => {
  await startClean();
  await removeAdded();
});
test.afterEach(async () => void (await removeAdded()));

async function stored(title: string) {
  const { data } = await service.from('events').select('id, starts_at, duration_minutes, repeat, weekdays, repeat_until').eq('user_id', DEV_USER_ID).eq('title', title);
  return data!.map(({ duration_minutes, ...e }) => ({ ...e, starts_at: new Date(e.starts_at).toISOString(), ends_at: new Date(Date.parse(e.starts_at) + duration_minutes * 60_000).toISOString() }));
}

const toast = (page: Page, title: string) => page.locator('.toast', { hasText: title });

for (const { sentence, title, shot, says, row, day, days } of EXAMPLES) {
  test(`"${title}" lands as said, in every view`, async ({ page }) => {
    const allDay = says.includes('all day');
    const [inMonth, inWeek] = (['month', 'week'] as const).map((view) => {
      const { from, to } = visibleRange(view, day);
      return days.filter((d) => d >= from && d <= to).length;
    });
    await signIn(page);
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(sentence);
    await proofShot(page, `${shot}-typed`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(toast(page, title)).toContainText(says);
    expect(await toast(page, title).locator('.link').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    const events = await stored(title);
    expect(events).toMatchObject([row]);
    if (process.env.PROOF_DIR) await toast(page, title).getByRole('button', { name: 'Undo' }).focus();
    await proofShot(page, `${shot}-toast`);

    await page.goto(`/?view=month&date=${day}`);
    const marks = phone(page) ? page.locator(`.month .bar[data-item-id="${events[0].id}"]`) : page.locator('.month .chip', { hasText: title });
    await expect(marks).toHaveCount(inMonth);
    if (allDay && !phone(page)) await expect(page.getByRole('button', { name: new RegExp(`^${title}, .* all day$`) })).toHaveCount(inMonth);
    await proofShot(page, `${shot}-month`);

    await page.goto(`/?view=week&date=${day}`);
    const rows = page.locator('.agenda-item', { hasText: title });
    if (phone(page)) {
      await expect(rows).toHaveCount(inWeek);
      await expect(rows.filter({ hasText: allDay ? 'All day' : '9am' })).toHaveCount(inWeek);
      await expect(rows.filter({ hasText: '12am' })).toHaveCount(0);
    } else {
      await expect(page.locator('.hg-span', { hasText: title })).toHaveCount(allDay ? 1 : 0);
      await expect(page.locator('.hg-block', { hasText: title })).toHaveCount(allDay ? 0 : inWeek);
    }
    await proofShot(page, `${shot}-week`);

    await page.goto(`/?view=day&date=${day}`);
    await expect(phone(page) ? rows : page.locator(allDay ? '.hg-span' : '.hg-block', { hasText: title })).toHaveCount(1);
    await proofShot(page, `${shot}-day`);
  });
}

test('an all-day event opens and edits by its days, and gets its times back', async ({ page }) => {
  await signIn(page);
  await page.goto(`/events/new?date=${monday}`);
  await page.getByLabel('Title').fill('Ski trip');
  await page.getByLabel('Multiple days').check();
  await page.getByLabel('End date').fill(friday);
  await page.getByLabel('All day').check();
  await expect(page.getByLabel('Start', { exact: true })).toHaveCount(0);
  await proofShot(page, 'form');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).not.toHaveURL(/\/events\//);
  expect(await stored('Ski trip')).toMatchObject([wholeDays(monday, friday)]);

  await page.goto(`/?view=day&date=${thursday}`);
  await page.getByRole('button', { name: /Ski trip/ }).first().click();
  await expect(page.getByRole('dialog').locator('.item-when')).toHaveText(/^Mon, \w+ \d+ – Fri, \w+ \d+, all day$/);
  await proofShot(page, 'sheet');

  await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('All day')).toBeChecked();
  await expect(page.getByLabel('End date')).toHaveValue(friday);
  await page.getByLabel('End date').fill(thursday);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).not.toHaveURL(/\/events\//);
  expect(await stored('Ski trip')).toMatchObject([wholeDays(monday, thursday)]);

  await page.goto(`/?view=day&date=${thursday}`);
  await page.getByRole('button', { name: /Ski trip/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('All day').uncheck();
  await page.getByLabel('Multiple days').uncheck();
  await expect(page.getByLabel('Start', { exact: true })).toHaveValue('12:00');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).not.toHaveURL(/\/events\//);
  expect(await stored('Ski trip')).toMatchObject([{ starts_at: at(monday, '12:00'), ends_at: at(monday, '13:00') }]);
});

test('renaming an event that ends in the repeated hour keeps its length', async ({ page }) => {
  const id = crypto.randomUUID();
  await service.from('events').insert({ id, user_id: DEV_USER_ID, title: 'Camping', starts_at: at('2027-11-06', '23:00'), duration_minutes: 180, repeat: 'once', weekdays: [], source: 'manual' }).throwOnError();
  await signIn(page);
  await page.goto(`/events/${id}`);
  await page.getByLabel('Title').fill('Career fair');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).not.toHaveURL(/\/events\//);
  const { data } = await service.from('events').select('title, duration_minutes').eq('id', id).single();
  expect(data).toEqual({ title: 'Career fair', duration_minutes: 180 });
});
