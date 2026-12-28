import { expect, test, type Page } from '@playwright/test';
import { atRest, clearPadTabs, DEV_USER_ID, OTHER_USER_ID, phone, proofShot, service, signIn, swipeAcross } from './helpers';

const EVENT = 'E2E locker cleanout';
const PAST_EVENT = 'E2E locker signup';
const SECRET = 'other locker 999';
const LINE = 'Locker 214, combo 3-19-7';
const filler = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `- towel ${from + i}`);
const GYM = [...filler(0, 34), '', `☐\u2002${LINE}`, ...filler(34, 50)].join('\n');

const trigger = (page: Page) => page.getByRole('button', { name: 'Find', exact: true });
const find = (page: Page) => page.getByRole('dialog', { name: 'Find' });
const field = (page: Page) => find(page).getByRole('combobox', { name: 'Find' });
const results = (page: Page) => find(page).getByRole('option');
const pad = (page: Page) => page.getByRole('dialog', { name: 'Scratch pad' });
const note = (page: Page) => pad(page).getByRole('textbox', { name: 'Scratch pad' });
const tab = (page: Page, name: string) => pad(page).getByRole('tab', { name, exact: true });
const openPad = (page: Page) => page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true }).click();
const closePad = (page: Page) => pad(page).getByRole('button', { name: 'Close' }).press('Enter');
const inDark = (page: Page, dark: boolean) => page.evaluate((theme) => void (document.documentElement.dataset.theme = theme), dark ? 'dark' : 'light');

async function search(page: Page, query: string) {
  await trigger(page).click();
  await field(page).fill(query);
}

async function seedTabs(user_id: string, ...tabs: { name: string; color?: string; body: string }[]) {
  const { error } = await service.from('scratch_tabs').insert(tabs.map((t, i) => ({
    color: null, ...t, id: crypto.randomUUID(), user_id, created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  })));
  expect(error).toBeNull();
}

async function clean() {
  await clearPadTabs();
  await service.from('scratch_tabs').delete().eq('user_id', OTHER_USER_ID).eq('body', SECRET);
  await service.from('events').delete().eq('user_id', DEV_USER_ID).in('title', [EVENT, PAST_EVENT]);
}

const shownLine = (page: Page) => note(page).evaluate((el: HTMLTextAreaElement) => {
  const top = parseFloat(el.style.getPropertyValue('--found-top'));
  const height = parseFloat(el.style.getPropertyValue('--found-height'));
  return {
    marked: el.hasAttribute('data-found'),
    top,
    inView: top >= el.scrollTop && top + height <= el.scrollTop + el.clientHeight,
    scrolled: el.scrollTop > 0,
    beforeCaret: el.value.slice(0, el.selectionStart).split('\n').at(-1),
    selected: el.selectionEnd - el.selectionStart,
  };
});

let restoreOldNote: (() => PromiseLike<unknown>) | undefined;

test.beforeEach(clean);
test.afterEach(async () => {
  await restoreOldNote?.();
  restoreOldNote = undefined;
  await clean();
});

test('find: a note line opens its tab at that line', async ({ page }) => {
  await seedTabs(DEV_USER_ID, { name: 'Groceries', color: '#93c08a', body: 'milk\neggs' }, { name: 'Gym', color: '#84b4dc', body: GYM });
  await seedTabs(OTHER_USER_ID, { name: 'Theirs', body: SECRET });
  const { error } = await service.from('events').insert([{ title: EVENT, days: 5 }, { title: PAST_EVENT, days: -5 }].map(({ title, days }) => ({
    user_id: DEV_USER_ID, title, starts_at: new Date(Date.now() + days * 86_400_000).toISOString(), duration_minutes: 60,
  })));
  expect(error).toBeNull();
  await signIn(page);
  await trigger(page).click();
  await expect(field(page)).toHaveAttribute('placeholder', /note/);
  expect(await field(page).evaluate((el: HTMLInputElement) => {
    const ink = document.createElement('canvas').getContext('2d')!;
    ink.font = getComputedStyle(el).font;
    return ink.measureText(el.placeholder).width + 2 * parseFloat(getComputedStyle(el).paddingLeft) <= el.clientWidth;
  })).toBe(true);
  await field(page).fill('locker');
  await expect(results(page).locator('.title')).toHaveText([EVENT, LINE, PAST_EVENT]);
  await expect(results(page).nth(1)).toHaveAccessibleName(`${LINE} Note, Gym`);
  await expect(results(page).nth(1).locator('mark')).toHaveText('Locker');
  await expect(find(page).getByRole('group')).toHaveCount(0);
  await proofShot(page, 'find-notes');
  await inDark(page, true);
  await proofShot(page, 'find-notes-dark');
  await inDark(page, false);

  await results(page).nth(1).click();
  await expect(find(page)).toHaveCount(0);
  await expect(tab(page, 'Gym')).toHaveAttribute('aria-selected', 'true');
  await atRest(page);
  expect(await shownLine(page)).toEqual({ marked: true, top: 35 * 28, inView: true, scrolled: true, beforeCaret: `☐\u2002${LINE}`, selected: 0 });
  if (phone(page)) {
    await expect(note(page)).not.toBeFocused();
    await expect(page.locator('.phone-keys')).toHaveCount(0);
  } else await expect(note(page)).toBeFocused();
  await proofShot(page, 'find-notes-opened');
  await inDark(page, true);
  await proofShot(page, 'find-notes-opened-dark');
  await inDark(page, false);

  await closePad(page);
  await expect(pad(page)).toHaveCount(0);
  await expect(trigger(page)).toBeFocused();

  await openPad(page);
  await expect(tab(page, 'Gym')).toHaveAttribute('aria-selected', 'true');
  await expect(note(page)).toBeFocused();
  await expect(note(page)).not.toHaveAttribute('data-found');
});

test('find: the mark leaves with the first edit or another tab, and undo and swipe still work', async ({ page }) => {
  await seedTabs(DEV_USER_ID, { name: 'Gym', body: GYM }, { name: 'Groceries', body: 'milk\neggs' });
  await signIn(page);
  await search(page, 'combo');
  await results(page).click();
  await expect(note(page)).toHaveAttribute('data-found');

  if (phone(page)) {
    await swipeAcross(page, note(page), -0.6);
    await expect(tab(page, 'Groceries')).toHaveAttribute('aria-selected', 'true');
    await expect(note(page)).not.toHaveAttribute('data-found');
    await swipeAcross(page, note(page), 0.6);
    await expect(tab(page, 'Gym')).toHaveAttribute('aria-selected', 'true');
    await closePad(page);
    await search(page, 'combo');
    await results(page).click();
    const box = (await note(page).boundingBox())!;
    const before = await note(page).evaluate((el) => el.scrollTop);
    await note(page).tap({ position: { x: box.width / 2, y: 40 } });
    await expect(note(page)).toBeFocused();
    await expect(page.locator('.phone-keys')).toBeVisible();
    expect(await note(page).evaluate((el: HTMLTextAreaElement) => el.selectionStart < el.value.length)).toBe(true);
    expect(Math.abs((await note(page).evaluate((el) => el.scrollTop)) - before)).toBeLessThan(120);
    await note(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 0));
  } else await note(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 0));

  await note(page).press('x');
  await expect(note(page)).toHaveValue(`x${GYM}`);
  await expect(note(page)).not.toHaveAttribute('data-found');
  await pad(page).getByRole('button', { name: 'Undo typing' }).click();
  await expect(note(page)).toHaveValue(GYM);
});

test('find: words typed a moment ago are found before they are saved', async ({ page }) => {
  await seedTabs(DEV_USER_ID, { name: 'Gym', body: 'towel' });
  await signIn(page);
  await page.route('**/rest/v1/scratch_tabs*', (route) => (route.request().method() === 'GET' ? route.fallback() : route.abort()));
  await openPad(page);
  await note(page).fill('towel\nlocker 7 by the showers');
  await closePad(page);
  await search(page, 'locker showers');
  await expect(results(page).locator('.title')).toHaveText(['locker 7 by the showers']);
  expect((await service.from('scratch_tabs').select('body').eq('user_id', DEV_USER_ID)).data).toEqual([{ body: 'towel' }]);
  await page.unroute('**/rest/v1/scratch_tabs*');
});

test('find: the note from before tabs is found, and a note found by its name opens', async ({ page }) => {
  const { data } = await service.from('profiles').select('scratch_pad').eq('user_id', DEV_USER_ID).single();
  await service.from('profiles').update({ scratch_pad: 'locker 12' }).eq('user_id', DEV_USER_ID);
  restoreOldNote = () => service.from('profiles').update({ scratch_pad: data!.scratch_pad }).eq('user_id', DEV_USER_ID);
  await signIn(page);
  await search(page, 'locker');
  await expect(results(page)).toHaveAccessibleName('locker 12 Note, Notes');
  await results(page).click();
  await expect(note(page)).toHaveValue('locker 12');
  await closePad(page);
  await search(page, 'notes');
  const named = find(page).getByRole('option', { name: 'Notes Note, Note', exact: true });
  await named.click();
  await expect(tab(page, 'Notes')).toHaveAttribute('aria-selected', 'true');
});

test('find: arrows and Enter choose a note, and it still opens offline', async ({ page, context }) => {
  await seedTabs(DEV_USER_ID, { name: 'Gym', body: 'locker 1\nlocker 2\nlocker 3\nlocker 4' });
  await signIn(page);
  await search(page, 'locker');
  await expect(results(page)).toHaveCount(3);
  await expect(results(page).last()).toContainText('Gym, 1 more line');
  await context.setOffline(true);
  await field(page).press('ArrowDown');
  await expect(results(page).nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(field(page)).toHaveAttribute('aria-activedescendant', (await results(page).nth(1).getAttribute('id'))!);
  await field(page).press('Enter');
  await expect(note(page)).toHaveAttribute('readonly');
  expect((await shownLine(page)).beforeCaret).toBe('locker 2');
  await context.setOffline(false);
});

test('find: arrows and Enter go through notes and calendar results as one list', async ({ page }) => {
  await seedTabs(DEV_USER_ID, { name: 'Gym', body: 'locker 1' });
  const { error } = await service.from('events').insert({ user_id: DEV_USER_ID, title: PAST_EVENT, starts_at: new Date(Date.now() - 5 * 86_400_000).toISOString(), duration_minutes: 60 });
  expect(error).toBeNull();
  await signIn(page);
  await search(page, 'locker');
  await expect(results(page).locator('.title')).toHaveText(['locker 1', PAST_EVENT]);
  await expect(results(page).nth(0)).toHaveAttribute('aria-selected', 'true');
  await field(page).press('ArrowDown');
  await expect(results(page).nth(1)).toHaveAttribute('aria-selected', 'true');
  await field(page).press('Enter');
  await expect(page.getByRole('dialog', { name: PAST_EVENT })).toBeVisible();
  await expect(pad(page)).toHaveCount(0);
});

test('find: a matching note never hides that the calendar is loading or couldn’t load', async ({ page }) => {
  await seedTabs(DEV_USER_ID, { name: 'Gym', body: 'locker 1' });
  await signIn(page);
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  await page.route('**/rest/v1/coursework*', async (route) => {
    await held;
    await route.fulfill({ status: 400, json: { message: 'The calendar didn’t load.' } });
  });
  await search(page, 'locker');
  await expect(results(page)).toHaveCount(1);
  await expect(find(page).getByRole('status')).toHaveText('Loading…');
  answer();
  await expect(find(page).getByRole('status')).toHaveText('The calendar didn’t load.');
  await expect(results(page)).toHaveCount(1);
});

test('find: the mark sits on its line when scrollbars take up room', async ({ playwright, launchOptions, viewport, baseURL }) => {
  const browser = await playwright.chromium.launch({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] });
  const page = await browser.newPage({ viewport, baseURL });
  await seedTabs(DEV_USER_ID, { name: 'Gym', body: `${'a '.repeat(20)}\n${'a '.repeat(30)}\nlocker 1` });
  await signIn(page);
  const markedAt = async () => {
    await search(page, 'locker');
    await results(page).click();
    await expect(note(page)).toHaveAttribute('data-found');
    const { top } = await shownLine(page);
    await closePad(page);
    return top;
  };
  const hidden = await page.addStyleTag({ content: '.scratch::-webkit-scrollbar { display: none; }' });
  const withoutScrollbars = await markedAt();
  await hidden.evaluate((el: HTMLElement) => (el.textContent = '.scratch::-webkit-scrollbar { width: 120px; }'));
  expect(await markedAt()).toBe(withoutScrollbars);
  await browser.close();
});
