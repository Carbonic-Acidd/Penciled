import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { CS_ID, DEV_USER_ID, NY, openAddSheet, phone, proofShot, service, signIn } from './helpers';

const TITLE = 'E2E photo';

test.use({ serviceWorkers: 'block' });

const today = todayIn(NY);
const soon = (days: number) => addDays(today, days);
const item = (over: object) => ({ kind: 'event', title: `${TITLE} fair`, date: soon(3), startTime: '19:00', endTime: null, location: null, classId: null, ...over });
const reply = [
  item({ location: 'Curry Student Center' }),
  item({ kind: 'assignment', title: `${TITLE} problem set`, date: soon(4), startTime: null, classId: CS_ID }),
  item({ kind: 'project', title: `${TITLE} poster`, date: soon(5), startTime: null }),
  item({ title: `${TITLE} already there`, date: soon(6) }),
  item({ title: `${TITLE} last week`, date: soon(-7) }),
  item({ title: `${TITLE} someday`, date: null }),
  item({ title: `${TITLE} sometime`, startTime: null }),
];

async function cleanUp() {
  for (const table of ['events', 'coursework']) await service.from(table).delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  await service.from('profiles').update({ theme: 'light' }).eq('user_id', DEV_USER_ID);
}
test.beforeEach(cleanUp);
test.afterEach(cleanUp);

const stored = async () => {
  const events = await service.from('events').select('title, starts_at, duration_minutes, location, source').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`).order('starts_at');
  const work = await service.from('coursework').select('title, class_id, kind, due_at, source').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  const at = (iso: string) => new Date(iso).toISOString();
  return {
    events: (events.data ?? []).map((e) => ({ ...e, starts_at: at(e.starts_at) })),
    work: (work.data ?? []).map((w) => ({ ...w, due_at: at(w.due_at) })),
  };
};

const picture = async (page: Page) => Buffer.from(await page.evaluate(() => {
  const canvas = document.createElement('canvas');
  canvas.width = 3000;
  canvas.height = 2000;
  return canvas.toDataURL('image/png').split(',')[1];
}), 'base64');

async function choose(page: Page) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Photo', exact: true }).click();
  await (await chooser).setFiles({ name: 'flyer.png', mimeType: 'image/png', buffer: await picture(page) });
}

const sizeOf = (page: Page, jpeg: string) => page.evaluate(async (data) => {
  const bitmap = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob());
  return [bitmap.width, bitmap.height];
}, jpeg);

const row = (page: Page, title: string) => page.getByRole('checkbox', { name: new RegExp(`${TITLE} ${title}`) });

for (const theme of ['light', 'dark']) {
  test(`add from a photo (${theme}): review what was found, add the checked ones, undo`, async ({ page }) => {
    const shot = (name: string) => proofShot(page, `${name}-${theme}`);
    await service.from('profiles').update({ theme }).eq('user_id', DEV_USER_ID);
    await service.from('events').insert({ user_id: DEV_USER_ID, title: `${TITLE} already there`, starts_at: zonedToUtc(soon(6), '19:00', NY).toISOString() }).throwOnError();
    const before = await stored();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    let sent = '';
    await page.route('**/api/photo-draft', async (route) => {
      sent = route.request().postDataJSON().image;
      await held;
      await route.fulfill({ json: { items: reply } });
    });
    await signIn(page);
    await openAddSheet(page);
    await shot('photo-button');
    await choose(page);
    await expect(page.getByRole('status').filter({ hasText: 'Reading your photo' })).toBeVisible();
    await expect(page.getByLabel('Quick add')).toBeHidden();
    await shot('photo-reading');
    answer();

    const add = page.getByRole('button', { name: 'Add 3' });
    await expect(add).toBeVisible();
    expect(sent.startsWith('/9j/')).toBe(true);
    expect(await sizeOf(page, sent)).toEqual([1600, 1067]);
    for (const name of ['fair', 'problem set', 'poster']) await expect(row(page, name)).toBeChecked();
    for (const name of ['already there', 'last week']) await expect(row(page, name)).not.toBeChecked();
    for (const name of ['someday', 'sometime']) await expect(row(page, name)).toBeDisabled();
    await expect(row(page, 'already there')).toHaveAccessibleName(/Already on your calendar/);
    await expect(row(page, 'last week')).toHaveAccessibleName(/Past date/);
    await expect(row(page, 'someday')).toHaveAccessibleName(/No date found/);
    await expect(row(page, 'sometime')).toHaveAccessibleName(/No time found/);
    await expect(row(page, 'problem set')).toHaveAccessibleName(/Due .*11:59pm.*CS/);
    await shot('photo-list');
    await page.locator('.photo-list').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await shot('photo-list-end');
    expect(await stored()).toEqual(before);

    await row(page, 'poster').uncheck();
    await expect(page.getByRole('button', { name: 'Add 2' })).toBeVisible();
    await row(page, 'poster').check();
    await add.click();
    const toast = page.locator('.toast').filter({ hasText: 'from your photo' });
    await expect(toast).toContainText('Added 3 from your photo');
    await expect(page.locator('.modal')).toHaveCount(0);
    await toast.getByRole('button', { name: 'Undo' }).focus();
    await shot('photo-added');
    expect(await stored()).toEqual({
      events: [
        { title: `${TITLE} fair`, starts_at: zonedToUtc(soon(3), '19:00', NY).toISOString(), duration_minutes: 60, location: 'Curry Student Center', source: 'quick_add' },
        { title: `${TITLE} poster`, starts_at: zonedToUtc(soon(5), '23:59', NY).toISOString(), duration_minutes: 1, location: null, source: 'quick_add' },
        { ...before.events[0] },
      ],
      work: [{ title: `${TITLE} problem set`, class_id: CS_ID, kind: 'assignment', due_at: zonedToUtc(soon(4), '23:59', NY).toISOString(), source: 'quick_add' }],
    });

    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(stored).toEqual(before);
  });
}

test('add from a photo: failures say so beside the sentence, a pasted picture is read, and offline turns it off', async ({ page, context }) => {
  const answers = [{ json: { items: [] } }, { status: 503, json: { error: 'busy' } }, { json: { items: [item({})] } }];
  await page.route('**/api/photo-draft', (route) => route.fulfill(answers.shift()));
  await signIn(page);
  await openAddSheet(page);
  await choose(page);
  await expect(page.getByRole('alert')).toHaveText('Couldn’t find any dates in that photo.');
  await expect(page.getByLabel('Quick add')).toBeVisible();
  await proofShot(page, 'photo-nothing-found');
  await choose(page);
  await expect(page.getByRole('alert')).toHaveText('Couldn’t read that photo. Try again, or type it in.');
  await proofShot(page, 'photo-unreadable');

  const png = [...await picture(page)];
  await page.getByLabel('Quick add').evaluate((el, bytes) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([new Uint8Array(bytes)], 'shot.png', { type: 'image/png' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, png);
  await expect(page.getByRole('button', { name: 'Add 1' })).toBeVisible();
  if (phone(page)) {
    await page.setViewportSize({ width: 320, height: 640 });
    await proofShot(page, 'photo-list-320');
    expect(await page.locator('.modal').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Quick add')).toBeVisible();
  if (phone(page)) {
    await proofShot(page, 'photo-button-320');
    const manual = (await page.locator('.add-manual').boundingBox())!;
    const button = (await page.getByRole('button', { name: 'Photo', exact: true }).boundingBox())!;
    expect(button.x + button.width).toBeLessThanOrEqual(manual.x + manual.width);
  }

  await context.setOffline(true);
  await expect(page.getByRole('button', { name: 'Photo', exact: true })).toBeDisabled();
  await context.setOffline(false);
  expect(await stored()).toEqual({ events: [], work: [] });
});
