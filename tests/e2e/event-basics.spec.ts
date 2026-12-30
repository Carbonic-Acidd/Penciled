import { expect, test } from '@playwright/test';
import { addDays, todayIn, utcToZoned, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, item, NY, openAddSheet, OTHER_USER_ID, phone, proofShot, service, signIn, startClean, TITLE } from './helpers';

test.beforeEach(startClean);

test('add, edit, complete and delete an item', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await signIn(page);

  await test.step('add with a sentence', async () => {
    await openAddSheet(page);
    await page.getByLabel('Quick add').fill(`${TITLE} tomorrow 3pm`);
    await page.getByLabel('Quick add').press('Enter');
    await expect(page.locator('.toast')).toContainText(`Added ${TITLE}`);
  });

  await test.step('open it from the toast and edit it', async () => {
    await page.locator('.toast').getByRole('button', { name: new RegExp(`Added ${TITLE}`) }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText(TITLE);
    await sheet.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Title').fill(`${TITLE} edited`);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first()).toBeVisible();
  });

  await test.step('mark it done', async () => {
    await page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark done' }).click();
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} edited.*done`) }).first()).toBeVisible();
    await expect(page.locator('.toast')).toHaveCount(0);
    await page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first().click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Mark not done' })).toBeVisible();
  });

  await test.step('Cancel asks before dropping unsaved changes', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Title').fill(`${TITLE} not saved`);
    page.removeAllListeners('dialog');
    let asked = '';
    page.once('dialog', (d) => ((asked = d.message()), void d.dismiss()));
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => asked).toContain('without saving');
    await expect(page).toHaveURL(/\/events\//);
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).not.toHaveURL(/\/events\//);
    page.on('dialog', (d) => d.accept());
  });

  await test.step('delete it', async () => {
    const popup = page.getByRole('dialog');
    if (!(await popup.isVisible())) await page.getByRole('button', { name: new RegExp(`${TITLE} edited`) }).first().click();
    await popup.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: /Delete event/ }).click();
    // The form navigates back only after the delete went through.
    await expect(page).not.toHaveURL(/\/events\//);
    await expect(page.getByRole('button', { name: new RegExp(`${TITLE} edited`) })).toHaveCount(0);
    const { count } = await service.from('events').select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
    expect(count).toBe(0);
  });
});

test('moving the start date of an overnight event moves its end too, earlier or later', async ({ page }) => {
  const friday = '2027-02-12';
  const { data } = await service.from('events').insert({
    user_id: DEV_USER_ID, title: `${TITLE} overnight`, starts_at: zonedToUtc(friday, '21:00', NY).toISOString(), duration_minutes: 240,
  }).select('id').single().throwOnError();
  const times = async () => (await service.from('events').select('starts_at, duration_minutes').eq('id', data.id).single().throwOnError()).data;
  await signIn(page);

  for (const [name, start, end] of [['earlier', '2027-02-05', '2027-02-06'], ['later', '2027-02-19', '2027-02-20']]) {
    await test.step(`moved ${name}`, async () => {
      await page.goto(`/events/${data.id}`);
      await page.getByLabel('Start date').fill('');
      await page.getByLabel('Start date').fill(start);
      await expect(page.getByLabel('End date')).toHaveValue(end);
      await proofShot(page, `overnight-moved-${name}`);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page).not.toHaveURL(/\/events\//);
      expect(await times()).toEqual({ starts_at: zonedToUtc(start, '21:00', NY).toISOString().replace('.000Z', '+00:00'), duration_minutes: 240 });
    });
  }
});

test('event form: a start time late in the day on the way to the right one leaves the event its length', async ({ page }) => {
  await signIn(page);
  await page.goto('/events/new?date=2027-02-10&start=13:00&end=16:00');
  const start = page.getByLabel('Start', { exact: true });
  const end = page.getByLabel('End', { exact: true });
  await page.getByLabel('Title').fill(`${TITLE} retyped`);
  await start.fill('23:00');
  await expect(end).toHaveValue('23:59');
  await start.fill('');
  await expect(end).toHaveValue('23:59');
  await start.fill('11:00');
  await expect(end).toHaveValue('14:00');
  await proofShot(page, 'start-retyped');

  await end.fill('10:30');
  await start.fill('09:00');
  await expect(end).toHaveValue('10:30');
  await start.fill('12:00');
  await expect(end).toHaveValue('13:30');
  await start.fill('09:00');
  await expect(end).toHaveValue('10:30');

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).not.toHaveURL(/\/events\//);
  const { data } = await service.from('events').select('starts_at, duration_minutes').eq('user_id', DEV_USER_ID).eq('title', `${TITLE} retyped`).single().throwOnError();
  expect(data).toEqual({ starts_at: '2027-02-10T14:00:00+00:00', duration_minutes: 90 });
  await startClean();
});

test('a delete on another device goes from the screen; another user’s delete reloads nothing', async ({ page }) => {
  const tomorrow = zonedToUtc(addDays(todayIn(NY), 1), '15:00', NY).toISOString();
  const add = async (user_id: string, title: string) => (await service.from('events').insert({ user_id, title, starts_at: tomorrow }).select('id').single().throwOnError()).data.id;
  const remove = (id: string) => service.from('events').delete().eq('id', id).throwOnError();
  const [mine, theirs] = [await add(DEV_USER_ID, `${TITLE} elsewhere`), await add(OTHER_USER_ID, `${TITLE} not mine`)];
  try {
    const joined = page.waitForEvent('websocket').then((ws) => ws.waitForEvent('framereceived', (f) => f.payload.includes('Subscribed to PostgreSQL')));
    await signIn(page);
    await joined;
    const shown = page.getByRole('button', { name: new RegExp(`${TITLE} elsewhere`) }).first();
    await expect(shown).toBeVisible();
    await page.waitForLoadState('networkidle');

    let reloads = 0;
    page.on('request', (r) => { if (r.method() === 'GET' && r.url().includes('/rest/v1/events')) reloads++; });
    await remove(theirs);
    await page.waitForTimeout(2_000);
    expect(reloads).toBe(0);

    await remove(mine);
    await expect(shown).toHaveCount(0);
    expect(reloads).toBeGreaterThan(0);
  } finally {
    await Promise.all([remove(mine), remove(theirs)]);
  }
});

test('a weekly event that would end before its first day is not saved, and says why', async ({ page }) => {
  const saved = async () => (await service.from('events').select('id').eq('user_id', DEV_USER_ID).eq('title', `${TITLE} weekly`).throwOnError()).data!.length;
  await signIn(page);
  await page.goto('/events/new?date=2027-03-01&start=15:00&end=16:00');
  await page.getByLabel('Title').fill(`${TITLE} weekly`);
  await page.getByRole('button', { name: 'Weekly' }).click();
  await page.getByLabel('Until (optional)').fill('2027-02-22');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Choose a later “Until” date');
  await expect(page).toHaveURL(/\/events\/new/);
  await proofShot(page, 'weekly-until');
  expect(await saved()).toBe(0);

  await page.getByLabel('Until (optional)').fill('2027-03-01');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: new RegExp(`${TITLE} weekly`) }).first()).toBeVisible();
  expect(await saved()).toBe(1);
  await startClean();
});

test('an empty day on a phone adds to that day, says what is hidden, and invites again once erased', async ({ page }) => {
  test.skip(!phone(page), 'The laptop day is an hour grid.');
  const date = '2031-03-04';
  const title = `${TITLE} empty day`;
  const add = page.getByRole('button', { name: /Add something/ });
  const hide = (hidden_types: string[]) => service.from('profiles').update({ hidden_types }).eq('user_id', DEV_USER_ID).throwOnError();
  const stored = async () => (await service.from('events').select('starts_at').eq('user_id', DEV_USER_ID).eq('title', title).throwOnError()).data!;
  await signIn(page);

  await test.step('tap, save, and land back on that day', async () => {
    await page.goto(`/?view=day&date=${date}`);
    await expect(add).toBeVisible();
    await proofShot(page, 'empty-day');
    await add.click();
    await expect(page).toHaveURL(`/events/new?date=${date}&start=12:00&end=13:00&view=day`);
    await page.getByLabel('Title').fill(title);
    await proofShot(page, 'empty-day-form');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(`/?view=day&date=${date}`);
    await expect(item(page, title)).toBeVisible();
    await expect(add).toHaveCount(0);
    await proofShot(page, 'empty-day-saved');
    expect((await stored()).map((e) => utcToZoned(new Date(e.starts_at), NY))).toMatchObject([{ date, time: '12:00' }]);
  });

  await test.step('a filtered-out item is called hidden', async () => {
    try {
      await hide(['event']);
      await page.reload();
      await expect(page.getByText('Hidden here: events')).toBeVisible();
      await expect(page.getByText('Nothing planned')).toHaveCount(0);
      await expect(add).toHaveCount(0);
      await proofShot(page, 'empty-day-hidden');
    } finally {
      await hide([]);
    }
  });

  await test.step('erasing the last item brings the row back', async () => {
    await service.from('events').update({ source: 'quick_add' }).eq('user_id', DEV_USER_ID).eq('title', title).throwOnError();
    await page.reload();
    await item(page, title).getByRole('button').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Undo add' }).click();
    await expect(item(page, title)).toHaveCount(0);
    await expect(add).toBeVisible();
    await expect.poll(stored).toEqual([]);
  });
});

test('today, an empty day starts at the next hour, and a day still loading takes no taps', async ({ page }) => {
  test.skip(!phone(page), 'The laptop day is an hour grid.');
  const today = todayIn(NY);
  const add = page.getByRole('button', { name: /Add something/ });
  await signIn(page);
  await page.clock.setFixedTime(zonedToUtc(today, '14:35', NY));
  let release = () => {};
  let held = Promise.resolve();
  await page.route(/\/rest\/v1\/(classes|events|coursework)\?/, async (route) => {
    await held;
    await route.fulfill({ json: [], headers: { 'content-range': '*/0', 'access-control-expose-headers': 'Content-Range' } });
  });
  await page.goto(`/?view=day&date=${addDays(today, 200)}`);
  await expect(add).toBeVisible();

  held = new Promise((r) => { release = r; });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(`/?view=day&date=${addDays(today, 201)}`);
  await expect(add).toHaveCount(0);
  release();
  await expect(add).toBeVisible();

  await page.goto(`/?view=day&date=${today}`);
  await add.click();
  await expect(page).toHaveURL(`/events/new?date=${today}&start=15:00&end=16:00&view=day`);
});
