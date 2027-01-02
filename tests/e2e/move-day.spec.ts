import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { formatDate } from '../../src/lib/format';
import { atRest, cleanWork, CS_ID, DEV_USER_ID, item, NY, phone, proofShot, service, signIn, startClean, TITLE, WORK } from './helpers';

const today = todayIn(NY);
const sunday = addDays(today, -weekdayOf(today));
const at = (date: string, time: string) => zonedToUtc(date, time, NY).toISOString();
const popup = (page: Page) => page.getByRole('dialog');
const moveButton = (page: Page) => popup(page).getByRole('button', { name: 'Move', exact: true });
const day = (page: Page, date: string) => popup(page).getByRole('group', { name: 'Move to' }).getByRole('button', { name: formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' }) });

async function open(page: Page, date: string, title: string) {
  await page.goto(`/?view=day&date=${date}`);
  await item(page, title).first().click();
  await expect(popup(page)).toBeVisible();
  await atRest(page);
}

test.beforeEach(startClean);

test('an event moves to another day in two taps and keeps its time, and Undo puts it back', async ({ page }) => {
  const [from, to] = [addDays(sunday, 2), addDays(sunday, 11)];
  const { data: added } = await service.from('events')
    .insert({ user_id: DEV_USER_ID, title: TITLE, starts_at: at(from, '15:00'), duration_minutes: 90, location: 'Snell Library', source: 'quick_add' }).select('id').single();
  const stored = async () => {
    const { data } = await service.from('events').select('starts_at, duration_minutes, is_edited').eq('id', added!.id).single();
    return [new Date(data!.starts_at).toISOString(), data!.duration_minutes, data!.is_edited];
  };
  let saves = 0;
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && r.url().includes('/events')) saves++;
  });
  await signIn(page);
  await open(page, from, TITLE);

  await test.step('a double tap on Move never picks a day', async () => {
    const button = (await moveButton(page).boundingBox())!;
    await page.mouse.dblclick(button.x + button.width / 2, button.y + button.height / 2);
    await page.waitForTimeout(300);
    expect(saves).toBe(0);
    if (phone(page)) await moveButton(page).click();
  });
  await expect(day(page, from)).toBeDisabled();
  await proofShot(page, 'move-days');

  await test.step('two quick taps on a day save it once', async () => {
    await day(page, to).dblclick();
    await expect(popup(page)).toHaveCount(0);
    await expect(page.locator('.toast')).toContainText(`Moved to ${formatDate(to)}, 3pm`);
    expect(await stored()).toEqual([at(to, '15:00'), 90, true]);
    expect(saves).toBe(1);
  });
  await test.step('an Undo that fails can be tried again', async () => {
    const undo = page.locator('.toast').getByRole('button', { name: 'Undo' });
    await page.route('**/rest/v1/events*', (route) => (route.request().method() === 'PATCH' ? route.abort('failed') : route.fallback()));
    await undo.click();
    await expect(page.locator('.toast')).toContainText('Couldn’t undo. Check your connection and try again.');
    expect(await stored()).toEqual([at(to, '15:00'), 90, true]);
    await undo.focus();
    await proofShot(page, 'undo-failed-move');
    await page.unroute('**/rest/v1/events*');
    await undo.click();
  });
  await expect.poll(stored).toEqual([at(from, '15:00'), 90, false]);
  await expect(item(page, TITLE)).toBeVisible();

  await test.step('later weeks are one tap further', async () => {
    await open(page, from, TITLE);
    await moveButton(page).click();
    await popup(page).getByRole('button', { name: 'Later weeks' }).click();
    await day(page, addDays(from, 14)).click();
    await expect.poll(stored).toEqual([at(addDays(from, 14), '15:00'), 90, true]);
  });
});

test('an exam in class takes the meeting on the day it moves to, and Undo restores its length', async ({ page }) => {
  await cleanWork();
  const [monday, wednesday] = [addDays(sunday, 8), addDays(sunday, 10)];
  const { data: added } = await service.from('coursework')
    .insert({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'exam', title: WORK, due_at: at(monday, '11:50'), duration_minutes: 60, source: 'canvas', canvas_url: 'https://example.edu/exam' }).select('id').single();
  const stored = async () => {
    const { data } = await service.from('coursework').select('due_at, duration_minutes, is_edited').eq('id', added!.id).single();
    return [new Date(data!.due_at).toISOString(), data!.duration_minutes, data!.is_edited];
  };
  try {
    await signIn(page);
    await open(page, monday, WORK);
    await moveButton(page).click();
    await proofShot(page, 'move-exam');
    const rows = await popup(page).locator('.secondary > *').evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().top));
    expect(rows.length).toBe(3);
    expect(new Set(rows).size).toBe(1);
    await day(page, wednesday).click();
    await expect(page.locator('.toast')).toContainText(`Moved to ${formatDate(wednesday)}, 2:50pm`);
    expect(await stored()).toEqual([at(wednesday, '14:50'), 100, true]);
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(stored).toEqual([at(monday, '11:50'), 60, false]);
  } finally {
    await cleanWork();
  }
});

test('classes and weekly events have no Move; offline it is off, and a failed save says so', async ({ page, context }) => {
  const wednesday = addDays(sunday, 10);
  const evening = (title: string, time: string, weekdays: number[]) =>
    ({ user_id: DEV_USER_ID, title: `${TITLE} ${title}`, starts_at: at(wednesday, time), repeat: weekdays.length ? 'weekly' : 'once', weekdays });
  const { error } = await service.from('events').insert([evening('weekly', '18:00', [3]), evening('once', '20:00', [])]);
  expect(error).toBeNull();
  await signIn(page);
  for (const title of ['MATH 2331', `${TITLE} weekly`]) {
    await open(page, wednesday, title);
    await expect(popup(page).getByRole('button', { name: 'Edit' })).toBeVisible();
    await expect(moveButton(page)).toHaveCount(0);
  }
  await open(page, wednesday, `${TITLE} once`);
  await context.setOffline(true);
  await expect(moveButton(page)).toBeDisabled();
  await context.setOffline(false);
  await expect(moveButton(page)).toBeEnabled();

  await page.route('**/rest/v1/events?*', (route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 500, json: { message: 'no' } }) : route.fallback()));
  await moveButton(page).click();
  await day(page, addDays(wednesday, 1)).click();
  await expect(page.locator('.toast')).toContainText(`Couldn’t move ${TITLE} once`);
  await expect(item(page, `${TITLE} once`)).toBeVisible();
});

test('the keyboard goes from Move into the days, and a slow save never closes the next popup', async ({ page }) => {
  const wednesday = addDays(sunday, 10);
  const evening = (title: string, time: string) => ({ user_id: DEV_USER_ID, title: `${TITLE} ${title}`, starts_at: at(wednesday, time) });
  await service.from('events').insert([evening('first', '18:00'), evening('second', '20:00')]).throwOnError();
  await signIn(page);
  await open(page, wednesday, `${TITLE} first`);
  await moveButton(page).press('Enter');
  await page.keyboard.press('Tab');
  await expect(popup(page).getByRole('button', { name: 'Earlier weeks' })).toBeFocused();

  let letItSave = () => {};
  const held = new Promise<void>((resolve) => (letItSave = resolve));
  await page.route('**/rest/v1/events?*', async (route) => {
    if (route.request().method() === 'PATCH') await held;
    await route.fallback();
  });
  await day(page, addDays(wednesday, 1)).click();
  await popup(page).press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await item(page, `${TITLE} second`).first().click();
  letItSave();
  await expect(item(page, `${TITLE} first`)).toHaveCount(0);
  await expect(popup(page)).toContainText(`${TITLE} second`);
});
