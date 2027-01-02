import { expect, test, type Page, type Request } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { atRest, CS_ID, DEV_USER_ID, NY, openAddSheet, phone, proofShot, service, signIn } from './helpers';

const TITLE = 'E2E photo';
const LONG = 'Lunch with Sam on Friday at noon, then the library until the problem set is finished and the poster is printed for Saturday';
const PHOTO_API = /\/api\/quick-add\?photo$/;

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

const FLYER = ['Club fair', 'Thursday at 7pm, Curry Student Center', 'Problem set 4', 'Due Friday by 11:59pm', 'Poster session', 'Saturday, room 458'];
const FLYER_TOP = 350;
const FLYER_STEP = 270;

const picture = async (page: Page) => Buffer.from(await page.evaluate(({ lines, top, step }) => {
  const canvas = document.createElement('canvas');
  canvas.width = 3000;
  canvas.height = 2000;
  const paper = canvas.getContext('2d')!;
  paper.fillStyle = '#fffdf7';
  paper.fillRect(0, 0, 3000, 2000);
  paper.fillStyle = '#343434';
  paper.font = '150px sans-serif';
  lines.forEach((line, i) => paper.fillText(line, 300, top + i * step));
  return canvas.toDataURL('image/png').split(',')[1];
}, { lines: FLYER, top: FLYER_TOP, step: FLYER_STEP }), 'base64');

async function choose(page: Page) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Photo', exact: true }).click();
  await (await chooser).setFiles({ name: 'flyer.png', mimeType: 'image/png', buffer: await picture(page) });
}

const sizeOf = (page: Page, jpeg: string) => page.evaluate(async (data) => {
  const bitmap = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob());
  return [bitmap.width, bitmap.height];
}, jpeg);

const thumb = (page: Page) => page.locator('.photo-thumb img');
const scribble = (page: Page) => page.locator('.photo-scribble path');

type Resize = { sheet: number; from: number; to: number };
const watchResizes = (page: Page) => page.addInitScript(() => {
  const sheets: Element[] = [];
  const seen = { resizes: [] as Resize[], last: null as Animation | null, slow: false };
  Object.assign(window, { seen });
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (frames, options) {
    const animation = animate.call(this, frames, options);
    if (!this.matches('.add-sheet') || !Array.isArray(frames)) return animation;
    if (seen.slow) Object.assign(animation, { currentTime: 100, playbackRate: 1e-7 });
    if ('height' in frames[0]) {
      if (!sheets.includes(this)) sheets.push(this);
      seen.resizes.push({ sheet: sheets.indexOf(this), from: parseFloat(`${frames[0].height}`), to: parseFloat(`${frames[1].height}`) });
      seen.last = animation;
    }
    return animation;
  };
});
type Seen = { seen: { resizes: Resize[]; last: Animation | null; slow: boolean } };
const resizes = (page: Page) => page.evaluate(() => (window as unknown as Seen).seen.resizes);
const resizeState = (page: Page) => page.evaluate(() => (window as unknown as Seen).seen.last?.playState);
const slowSheet = (page: Page, slow: boolean) => page.evaluate((to) => void ((window as unknown as Seen).seen.slow = to), slow);
const sheetHeight = async (page: Page) => {
  await atRest(page);
  await expect(page.locator('.add-sheet[data-morphing]')).toHaveCount(0);
  return page.locator('.add-sheet').evaluate((el: HTMLElement) => el.offsetHeight);
};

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
    await page.route(PHOTO_API, async (route) => {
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
    await expect(thumb(page)).toBeVisible();
    if (process.env.PROOF_DIR) await page.waitForTimeout(3500);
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

    await page.route(/\/rest\/v1\/(events|coursework)/, (route) => (route.request().method() === 'DELETE' ? route.abort('failed') : route.fallback()));
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(toast).toContainText('Couldn’t undo. Check your connection and try again.');
    await page.unroute(/\/rest\/v1\/(events|coursework)/);
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(stored).toEqual(before);
  });
}

test('add from a photo: failures say so beside the sentence, a pasted picture is read, and offline turns it off', async ({ page, context }) => {
  const answers = [{ json: { items: [] } }, { status: 503, json: { error: 'busy' } }, { json: { items: [item({})] } }];
  await page.route(PHOTO_API, (route) => route.fulfill(answers.shift()));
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
  await expect(page.locator('.photo-panel').getByRole('button', { name: 'Back' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.modal')).toHaveCount(0);
  await openAddSheet(page);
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

const answerWith = (page: Page, items: object[]) => page.route(PHOTO_API, (route) => route.fulfill({ json: { items } }));

const pasteInto = (page: Page, { png, text }: { png: number[]; text?: string }) => page.getByLabel('Quick add').evaluate((el, { bytes, words }) => {
  const clipboardData = new DataTransfer();
  clipboardData.items.add(new File([new Uint8Array(bytes)], 'shot.png', { type: 'image/png' }));
  if (words) clipboardData.items.add(words, 'text/plain');
  return el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
}, { bytes: png, words: text });

const isInsert = (table: string) => (request: Request) => request.method() === 'POST' && new URL(request.url()).pathname === `/rest/v1/${table}`;

function held() {
  let release = () => {};
  const passed = new Promise<void>((resolve) => (release = resolve));
  return { release: () => release(), passed };
}

const both = [item({}), item({ kind: 'assignment', title: `${TITLE} problem set`, classId: CS_ID, startTime: null })];

test('add from a photo: a failure shows with a sentence already written, until the student types', async ({ page }) => {
  await page.route(PHOTO_API, (route) => route.fulfill({ status: 503, json: { error: 'busy' } }));
  await signIn(page);
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill('half a sentence');
  await choose(page);
  await expect(page.getByRole('alert')).toHaveText('Couldn’t read that photo. Try again, or type it in.');
  await proofShot(page, 'photo-unreadable-with-text');
  await page.getByLabel('Quick add').fill('half a sentence more');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('add from a photo: pasting words, or pasting offline, is left alone', async ({ page, context }) => {
  let asked = 0;
  await page.route(PHOTO_API, (route) => (asked++, route.fulfill({ json: { items: [] } })));
  await signIn(page);
  await openAddSheet(page);
  const png = [...await picture(page)];
  expect(await pasteInto(page, { png, text: 'Lunch Friday' })).toBe(true);
  await context.setOffline(true);
  await expect(page.getByRole('button', { name: 'Photo', exact: true })).toBeDisabled();
  expect(await pasteInto(page, { png })).toBe(true);
  expect(asked).toBe(0);
});

test('add from a photo: a reply that lands after Close shows nothing', async ({ page }) => {
  const { release, passed } = held();
  await page.route(PHOTO_API, async (route) => (await passed, route.fulfill({ json: { items: both } })));
  await signIn(page);
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill('half a sentence');
  const sent = page.waitForRequest(PHOTO_API);
  await choose(page);
  await sent;
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.modal')).toHaveCount(0);
  await openAddSheet(page);
  await expect(page.getByLabel('Quick add')).toHaveValue('half a sentence');
  const answered = page.waitForResponse(PHOTO_API);
  release();
  await (await answered).finished();
  await page.waitForTimeout(500);
  await expect(page.locator('.photo-panel')).toHaveCount(0);
  await expect(page.getByLabel('Quick add')).toBeVisible();
  expect(await stored()).toEqual({ events: [], work: [] });
});

test('add from a photo: one sheet changes shape from the sentence to the photo to the list', async ({ page }) => {
  const { release, passed } = held();
  await page.route(PHOTO_API, async (route) => (await passed, route.fulfill({ json: { items: both } })));
  await watchResizes(page);
  await signIn(page);
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill(LONG);
  const typing = await sheetHeight(page);
  await choose(page);
  await expect(thumb(page)).toHaveAttribute('src', /^data:image\/jpeg/);
  const reading = await sheetHeight(page);
  await expect(scribble(page)).toHaveCSS('animation-direction', 'alternate');
  await expect(scribble(page)).toHaveCSS('animation-iteration-count', 'infinite');
  const inked = await scribble(page).evaluate((el) => {
    const [slide] = el.getAnimations();
    const lasts = Number(slide.effect!.getTiming().duration);
    slide.pause();
    const ends = [0, 0.5, 1, 1.5].map((at) => {
      slide.currentTime = at * lasts;
      const { strokeDasharray, strokeDashoffset } = getComputedStyle(el);
      const from = 0 - parseFloat(strokeDashoffset);
      return [from, from + parseFloat(strokeDasharray)].map(Math.round);
    });
    slide.play();
    return ends;
  });
  expect(inked).toEqual([[0, 10], [18, 82], [90, 100], [18, 82]]);
  const kept = await thumb(page).elementHandle();
  release();
  await expect(page.getByRole('status').filter({ hasText: 'Here’s what I found' })).toBeVisible();
  const found = await sheetHeight(page);
  expect(await kept!.evaluate((el) => el.isConnected)).toBe(true);
  expect(await resizes(page)).toEqual([
    { sheet: 0, from: typing, to: reading },
    { sheet: 0, from: reading, to: found },
  ]);
});

const failPhoto = async (page: Page) => {
  const { release, passed } = held();
  await page.route(PHOTO_API, async (route) => (await passed, route.fulfill({ status: 503, json: { error: 'busy' } })));
  return release;
};

test('add from a photo: a failure while the sheet is still changing shape turns it around from where it is', async ({ page }) => {
  const fail = await failPhoto(page);
  await watchResizes(page);
  await signIn(page);
  await openAddSheet(page);
  await sheetHeight(page);
  await slowSheet(page, true);
  await choose(page);
  await expect(thumb(page)).toBeVisible();
  fail();
  await expect(page.locator('.add-sheet > [inert] .photo-scribble path')).toHaveAttribute('style', /stroke-dasharray: .+stroke-dashoffset: /);
  await slowSheet(page, false);
  await page.evaluate(() => (window as unknown as Seen).seen.last!.finish());
  const typing = await sheetHeight(page);
  const [away, back] = await resizes(page);
  expect(back.from).toBeLessThan(away.from);
  expect(back.from).toBeGreaterThan(away.to);
  expect(back.to).toBe(typing);
  await expect(page.locator('.photo-panel')).toHaveCount(0);
  await expect(page.locator('.add-sheet > [inert]')).toHaveCount(0);
  await page.getByLabel('Quick add').fill('still works');
});

const holdSentence = async (page: Page) => {
  const { release, passed } = held();
  await page.route(/\/api\/quick-add$/, async (route) => (await passed, route.fulfill({ status: 422, json: { error: 'I couldn’t find a date in that.' } })));
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill(LONG);
  await page.getByLabel('Quick add').press('Enter');
  await expect(page.locator('.modal')).toHaveCount(0);
  await openAddSheet(page);
  return release;
};

test('add from a photo: a long sentence that comes back while a photo is read is made room for on the way back', async ({ page }) => {
  const fail = await failPhoto(page);
  await watchResizes(page);
  await signIn(page);
  const release = await holdSentence(page);
  await choose(page);
  await expect(thumb(page)).toBeVisible();
  await sheetHeight(page);
  release();
  await expect(page.getByLabel('Quick add')).toHaveValue(LONG);
  fail();
  await expect(page.getByLabel('Quick add')).toBeVisible();
  const typing = await sheetHeight(page);
  expect((await resizes(page)).at(-1)!.to).toBe(typing);
  expect(await page.getByLabel('Quick add').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
});

test('add from a photo: closing mid-change holds the sheet’s shape, and coming back lets it go on', async ({ page }) => {
  test.skip(!phone(page), 'the + carries the sheet on phones only');
  const fail = await failPhoto(page);
  await watchResizes(page);
  await signIn(page);
  const release = await holdSentence(page);
  await atRest(page);
  await choose(page);
  await expect(thumb(page)).toBeVisible();
  await sheetHeight(page);
  await slowSheet(page, true);
  fail();
  await expect.poll(async () => (await resizes(page)).length).toBe(2);
  expect(await resizeState(page)).toBe('running');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect.poll(() => resizeState(page)).toBe('paused');
  release();
  await expect.poll(() => resizeState(page)).toBe('running');
  expect(await resizes(page)).toHaveLength(2);
});

test('add from a photo: a sentence that fails as a photo is closed comes back to quick add, not to the photo', async ({ page }) => {
  test.skip(!phone(page), 'the + carries the sheet on phones only');
  await page.route(PHOTO_API, () => {});
  await watchResizes(page);
  await signIn(page);
  const release = await holdSentence(page);
  await choose(page);
  await expect(thumb(page)).toBeVisible();
  await sheetHeight(page);
  await slowSheet(page, true);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.modal-backdrop.leaving')).toHaveCount(1);
  release();
  await expect(page.getByLabel('Quick add')).toHaveValue(LONG);
  await expect(page.locator('.photo-panel:not([inert])')).toHaveCount(0);
  await expect(page.getByLabel('Quick add')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('I couldn’t find a date in that.');
});

test('add from a photo: with reduced motion the sheet switches at once and the line rests drawn', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { release, passed } = held();
  await page.route(PHOTO_API, async (route) => (await passed, route.fulfill({ json: { items: [item({})] } })));
  await watchResizes(page);
  await signIn(page);
  await openAddSheet(page);
  await choose(page);
  await expect(thumb(page)).toBeVisible();
  await atRest(page);
  await expect(scribble(page)).toHaveCSS('stroke-dashoffset', '0px');
  await expect(page.locator('.photo-said')).toHaveCSS('animation-name', 'none');
  await proofShot(page, 'photo-reading-reduced-motion');
  release();
  await expect(page.getByRole('button', { name: 'Add 1' })).toBeVisible();
  expect(await resizes(page)).toEqual([]);
});

test('add from a photo: a double tap on Add writes once', async ({ page }) => {
  const { release, passed } = held();
  let inserts = 0;
  await answerWith(page, both);
  await page.route('**/rest/v1/events?*', async (route) => {
    if (isInsert('events')(route.request())) await passed;
    await route.fallback();
  });
  page.on('request', (request) => void (isInsert('events')(request) && inserts++));
  await signIn(page);
  await openAddSheet(page);
  await choose(page);
  await page.getByRole('button', { name: 'Add 2' }).dblclick();
  release();
  await expect(page.locator('.toast').filter({ hasText: 'from your photo' })).toContainText('Added 2');
  expect(inserts).toBe(1);
  const { events, work } = await stored();
  expect([events.length, work.length]).toEqual([1, 1]);
});

const failCoursework = (page: Page, before: Promise<void> = Promise.resolve()) => page.route('**/rest/v1/coursework?*', async (route) => {
  if (!isInsert('coursework')(route.request())) return route.fallback();
  await before;
  await route.fulfill({ status: 500, json: { message: 'no' } });
});

test('add from a photo: if the coursework can’t be written, the events aren’t kept', async ({ page }) => {
  await answerWith(page, both);
  await failCoursework(page);
  await signIn(page);
  await openAddSheet(page);
  await choose(page);
  const written = page.waitForResponse((r) => isInsert('events')(r.request()));
  await page.getByRole('button', { name: 'Add 2' }).click();
  expect((await written).ok()).toBe(true);
  await expect(page.getByRole('alert')).toHaveText('Couldn’t add those. Try again.');
  await expect.poll(stored).toEqual({ events: [], work: [] });
});

const editor = (page: Page) => page.getByRole('group', { name: /^Edit E2E photo|^Edit item/ });
const edit = (page: Page, title: string) => page.getByRole('button', { name: `Edit ${TITLE} ${title}`, exact: true });

for (const theme of ['light', 'dark']) {
  test(`add from a photo (${theme}): fix what was read wrong, check it, add it`, async ({ page }) => {
    const shot = (name: string) => proofShot(page, `${name}-${theme}`);
    await service.from('profiles').update({ theme }).eq('user_id', DEV_USER_ID);
    await service.from('events').insert({ user_id: DEV_USER_ID, title: `${TITLE} someday`, starts_at: zonedToUtc(soon(40), '19:00', NY).toISOString() }).throwOnError();
    const before = await stored();
    await answerWith(page, [
      item({ endTime: '20:30' }),
      item({ title: `${TITLE} poster`, date: soon(5) }),
      item({ title: `${TITLE} someday`, date: null }),
      item({ title: `${TITLE} sometime`, startTime: null }),
    ]);
    await signIn(page);
    await openAddSheet(page);
    await choose(page);
    await expect(row(page, 'someday')).toBeDisabled();

    await edit(page, 'someday').click();
    await expect(editor(page)).toBeFocused();
    for (const field of ['Title', 'Location']) await expect(editor(page).getByLabel(field)).toBeInViewport({ ratio: 1 });
    await shot('photo-edit-no-date');
    await editor(page).getByLabel('Date').fill(soon(40));
    await expect(row(page, 'someday')).toHaveAccessibleName(/Already on your calendar/);
    await editor(page).getByLabel('Date').fill(soon(8));
    await expect(row(page, 'someday')).toBeEnabled();
    await expect(row(page, 'someday')).not.toBeChecked();
    await shot('photo-edit-date-filled');
    await page.getByRole('button', { name: `Done editing ${TITLE} someday` }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(edit(page, 'someday')).toBeFocused();
    await row(page, 'someday').check();

    await page.getByText(`${TITLE} sometime`).click({ force: true });
    await editor(page).getByLabel('Start').fill('12:15');
    await row(page, 'sometime').check();

    await edit(page, 'fair').click();
    await expect(editor(page)).toHaveCount(1);
    await editor(page).getByLabel('Title').fill('');
    await expect(page.getByRole('checkbox', { name: /No title/ })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Add 3' })).toBeVisible();
    await editor(page).getByLabel('Title').fill(`${TITLE} night`);
    for (const time of ['', '23:00', '17:00']) await editor(page).getByLabel('Start').fill(time);
    await expect(editor(page).getByLabel('End')).toHaveValue('18:30');
    await editor(page).getByLabel('Location').fill('Ell Hall');
    await shot('photo-edit-title');
    await editor(page).getByLabel('End').press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await expect(edit(page, 'night')).toBeFocused();

    await edit(page, 'poster').click();
    await editor(page).getByLabel('Type').selectOption('Assignment');
    await editor(page).getByLabel('Class').selectOption(CS_ID);
    await editor(page).getByLabel('Due time').fill('');
    await expect(row(page, 'poster')).toHaveAccessibleName(/Due .*11:59pm.*CS/);
    await shot('photo-edit-coursework');
    expect(await stored()).toEqual(before);

    await page.getByRole('button', { name: 'Add 4' }).click();
    const toast = page.locator('.toast').filter({ hasText: 'from your photo' });
    await expect(toast).toContainText('Added 4 from your photo');
    const event = (title: string, days: number, time: string, minutes: number, location: string | null) =>
      ({ title: `${TITLE} ${title}`, starts_at: zonedToUtc(soon(days), time, NY).toISOString(), duration_minutes: minutes, location, source: 'quick_add' });
    expect(await stored()).toEqual({
      events: [event('sometime', 3, '12:15', 60, null), event('night', 3, '17:00', 90, 'Ell Hall'), event('someday', 8, '19:00', 60, null), ...before.events],
      work: [{ title: `${TITLE} poster`, class_id: CS_ID, kind: 'assignment', due_at: zonedToUtc(soon(5), '23:59', NY).toISOString(), source: 'quick_add' }],
    });
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(stored).toEqual(before);
  });
}

test('add from a photo: an edit after a save that half worked is what gets saved', async ({ page }) => {
  await answerWith(page, both);
  await failCoursework(page);
  await page.route('**/rest/v1/events?*', (route) => (route.request().method() === 'DELETE' ? route.abort() : route.fallback()));
  await signIn(page);
  await openAddSheet(page);
  await choose(page);
  await page.getByRole('button', { name: 'Add 2' }).click();
  await expect(page.getByRole('alert')).toHaveText('Couldn’t add those. Try again.');
  await page.unrouteAll();
  await edit(page, 'fair').click();
  await editor(page).getByLabel('Type').selectOption('Assignment');
  await editor(page).getByLabel('Class').selectOption(CS_ID);
  await editor(page).getByLabel('Due time').fill('08:30');
  await page.getByRole('button', { name: 'Add 2' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'from your photo' })).toContainText('Added 2');
  const { events, work } = await stored();
  expect(events).toEqual([]);
  expect(work).toHaveLength(2);
  expect(work).toContainEqual(expect.objectContaining({ title: `${TITLE} fair`, due_at: zonedToUtc(soon(3), '08:30', NY).toISOString() }));
});

test('add from a photo: the edit fields fit a small phone, with the keys up too', async ({ page }) => {
  test.skip(!phone(page), 'phone only');
  await page.setViewportSize({ width: 320, height: 640 });
  await answerWith(page, [item({}), item({ title: `${TITLE} someday`, date: null })]);
  await signIn(page);
  await openAddSheet(page);
  await choose(page);
  await edit(page, 'someday').click();
  await proofShot(page, 'photo-edit-320');
  expect(await page.locator('.modal, .photo-list').evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth))).toBe(true);
  await editor(page).getByLabel('Location').click();
  await proofShot(page, 'photo-edit-320-keys');
  await expect(editor(page).getByLabel('Location')).toBeInViewport({ ratio: 1 });
});

test('add from a photo: a save that fails after Close is said in a toast', async ({ page }) => {
  const { release, passed } = held();
  await answerWith(page, both);
  await failCoursework(page, passed);
  await signIn(page);
  await openAddSheet(page);
  await choose(page);
  const sent = page.waitForRequest(isInsert('coursework'));
  await page.getByRole('button', { name: 'Add 2' }).click();
  await sent;
  await page.getByRole('button', { name: 'Close' }).click();
  release();
  const toast = page.locator('.toast').filter({ hasText: 'from your photo' });
  await expect(toast).toContainText('Couldn’t add those from your photo.');
  await toast.hover();
  await proofShot(page, 'photo-save-failed-after-close');
  await expect.poll(stored).toEqual({ events: [], work: [] });
});
