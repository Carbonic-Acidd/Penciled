import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { atRest, cleanWork, DEV_USER_ID, firstClassId, item, NY, proofShot, service, signIn, startClean, TITLE, WORK } from './helpers';

test.beforeEach(startClean);

const today = todayIn(NY);
const at = (time: string) => zonedToUtc(today, time, NY).toISOString();
const addEvent = async (values: { title: string; starts_at: string; repeat?: string; weekdays?: number[]; notes?: string; color?: string }) =>
  (await service.from('events').insert({ user_id: DEV_USER_ID, duration_minutes: 60, timezone: NY, ...values }).select('*').single().throwOnError()).data;
const eventRow = async (id: string) => (await service.from('events').select('*').eq('id', id).maybeSingle().throwOnError()).data;
const shown = (page: Page, title: string) => item(page, title).filter({ visible: true });
const toastOf = (page: Page) => page.locator('.toast');
const openForm = async (page: Page, title: string) => {
  await shown(page, title).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
};
const noQuestions = (page: Page) => {
  const asked: string[] = [];
  page.on('dialog', (d) => (asked.push(d.message()), void d.accept()));
  return asked;
};

test('deleting a weekly event goes back to its week and Undo brings back every column and done week', async ({ page }) => {
  const asked = noQuestions(page);
  const title = `${TITLE} chess`;
  const before = await addEvent({ title, starts_at: zonedToUtc(addDays(today, -14), '15:00', NY).toISOString(), repeat: 'weekly', weekdays: [weekdayOf(today)], notes: 'Bring a clock', color: '#2f9e6e' });
  await service.from('occurrence_completions').insert({ user_id: DEV_USER_ID, event_id: before.id, occurrence_date: addDays(today, -7) }).throwOnError();
  const marks = async () => (await service.from('occurrence_completions').select('*').eq('event_id', before.id).throwOnError()).data;
  const done = await marks();
  await signIn(page);
  await page.goto(`/?view=week&date=${today}`);
  await openForm(page, title);
  await page.getByLabel('Title').fill(`${title} half typed`);
  await page.getByRole('button', { name: 'Delete event' }).click();

  await expect(page).toHaveURL(`/?view=week&date=${today}`);
  await expect(page.locator('.eraser-sprite')).toHaveCount(1);
  await expect(toastOf(page)).toContainText(`Deleted every week of ${title}`);
  await expect(shown(page, title)).toHaveCount(0);
  expect(await eventRow(before.id)).toBeNull();
  const undo = toastOf(page).getByRole('button', { name: 'Undo' });
  await undo.focus();
  await proofShot(page, 'deleted');

  await undo.click();
  await expect(shown(page, title).first()).toBeVisible();
  await expect(toastOf(page)).toHaveCount(0);
  expect(await eventRow(before.id)).toEqual(before);
  expect(done).toHaveLength(1);
  expect(await marks()).toEqual(done);
  expect(asked).toEqual([]);
});

test('a second delete keeps the first one’s Undo, and Ctrl+Z brings both back, with reduced motion too', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const asked = noQuestions(page);
  await cleanWork();
  const title = `${TITLE} dentist`;
  const event = await addEvent({ title, starts_at: at('15:00') });
  const { data: work } = await service.from('coursework')
    .insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at: at('17:00'), details: 'Two pages', is_edited: true }).select('*').single().throwOnError();
  const workRow = async () => (await service.from('coursework').select('*').eq('id', work.id).maybeSingle().throwOnError()).data;
  try {
    await signIn(page);
    await page.goto(`/?view=day&date=${today}`);
    await openForm(page, title);
    await page.getByRole('button', { name: 'Delete event' }).click();
    await expect(toastOf(page)).toContainText(`Deleted ${title}`);
    await toastOf(page).getByRole('button', { name: 'Undo' }).focus();
    await shown(page, WORK).first().evaluate((el) => (el.matches('button') ? el : el.querySelector<HTMLElement>('.agenda-open')!).click());
    await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: 'Delete assignment' }).click();
    await expect(toastOf(page)).toContainText(`Deleted ${WORK} and 1 more`);
    expect(await workRow()).toBeNull();

    await page.keyboard.press('Control+z');
    await expect(shown(page, title).first()).toBeVisible();
    await expect(shown(page, WORK).first()).toBeVisible();
    expect(await eventRow(event.id)).toEqual(event);
    expect(await workRow()).toEqual(work);
    expect(asked).toEqual([]);
  } finally {
    await cleanWork();
  }
});

test('a delete or an Undo that fails says so and loses nothing', async ({ page }) => {
  const title = `${TITLE} recital`;
  const event = await addEvent({ title, starts_at: at('15:00') });
  await signIn(page);
  await page.goto(`/?view=day&date=${today}`);

  await test.step('offline, the form stays and nothing is deleted', async () => {
    await openForm(page, title);
    await page.context().setOffline(true);
    await page.getByRole('button', { name: 'Delete event' }).click();
    await expect(page.getByRole('alert')).toContainText('You’re offline');
    await expect(page.getByLabel('Title')).toHaveValue(title);
    await page.context().setOffline(false);
    await expect(page.locator('.offline-tag')).toHaveCount(0);
  });

  await test.step('the server refuses the delete: the form stays and says so', async () => {
    await page.route(/\/rest\/v1\/events/, (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 500, json: { message: 'no' } }) : route.fallback()));
    await page.getByRole('button', { name: 'Delete event' }).click();
    await expect(page.getByRole('alert')).toContainText('Couldn’t delete the event');
    expect(await eventRow(event.id)).toEqual(event);
    await page.unrouteAll();
  });

  await test.step('a delete whose answer was lost still offers Undo on the next tap', async () => {
    await page.route(/\/rest\/v1\/events/, async (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      await route.fetch();
      await route.abort();
    });
    await page.getByRole('button', { name: 'Delete event' }).click();
    await expect.poll(() => eventRow(event.id)).toBeNull();
    await expect(page.getByRole('button', { name: 'Delete event' })).toBeEnabled();
    await page.unrouteAll();
    await page.context().setOffline(true);
    await page.context().setOffline(false);
    await expect(page.locator('.offline-tag')).toHaveCount(0);
    await page.getByRole('button', { name: 'Delete event' }).click();
    await toastOf(page).getByRole('button', { name: 'Undo' }).click();
    await expect(shown(page, title).first()).toBeVisible();
    expect(await eventRow(event.id)).toEqual(event);
  });

  await test.step('the Undo fails, then Try again works', async () => {
    await openForm(page, title);
    await page.getByRole('button', { name: 'Delete event' }).click();
    await expect(toastOf(page)).toContainText(`Deleted ${title}`);
    await page.route(/\/rest\/v1\/events/, (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
    await toastOf(page).getByRole('button', { name: 'Undo' }).click();
    await expect(toastOf(page)).toContainText('Couldn’t undo');
    await toastOf(page).getByRole('button', { name: 'Try again' }).focus();
    await proofShot(page, 'undo-failed');
    expect(await eventRow(event.id)).toBeNull();
    await page.unrouteAll();
    await toastOf(page).getByRole('button', { name: 'Try again' }).click();
    await expect(shown(page, title).first()).toBeVisible();
    expect(await eventRow(event.id)).toEqual(event);
  });

  await test.step('already deleted on another device: the form says so', async () => {
    await atRest(page);
    await openForm(page, title);
    await expect(page.getByLabel('Title')).toHaveValue(title);
    await service.from('events').delete().eq('id', event.id).throwOnError();
    await page.getByRole('button', { name: 'Delete event' }).click();
    await expect(page.getByRole('alert')).toContainText('already been deleted');
  });
});

test('the item stays under the eraser until it is rubbed out, though it is already deleted', async ({ page }) => {
  const title = `${TITLE} rubbed out`;
  const event = await addEvent({ title, starts_at: at('15:00') });
  await signIn(page);
  await page.goto(`/?view=day&date=${today}`);
  await openForm(page, title);
  await page.getByRole('button', { name: 'Delete event' }).click();
  await expect(page.locator('.eraser-sprite')).toHaveCount(1);
  await expect(shown(page, title)).toHaveCount(1);
  expect(await eventRow(event.id)).toBeNull();
  await page.reload();
  await expect(page.locator('.day-view, .hg-cols').first()).toBeVisible();
  await expect(shown(page, title)).toHaveCount(0);
});
