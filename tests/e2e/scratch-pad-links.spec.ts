import { expect, test, type Locator, type Page } from '@playwright/test';
import { atRest, clearPadTabs, DEV_USER_ID, phone, proofShot, service, signIn } from './helpers';

const PLAIN_MARK = '\u200c';
const pad = (page: Page) => page.getByRole('dialog', { name: 'Scratch pad' });
const note = (page: Page) => pad(page).getByRole('textbox', { name: 'Scratch pad' });
const underlined = (page: Page) => pad(page).locator('.link-lines a');
const tools = (page: Page) => pad(page).getByRole('group', { name: /^Link / });
const openPad = (page: Page) => page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true }).click();
const bodies = async () => (await service.from('scratch_tabs').select('body').eq('user_id', DEV_USER_ID).order('created_at')).data?.map((t) => t.body);

async function seedNotes(...notes: { name: string; body: string }[]) {
  const { error } = await service.from('scratch_tabs').insert(notes.map((n, i) => ({
    ...n, color: null, id: crypto.randomUUID(), user_id: DEV_USER_ID, created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  })));
  expect(error).toBeNull();
}

async function tapOn(page: Page, link: Locator, past = 0) {
  await atRest(page);
  const box = (await link.boundingBox())!;
  const x = past ? box.x + box.width + past : box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await (phone(page) ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
}

async function opens(page: Page, act: () => Promise<unknown>, address: string) {
  const opened = page.context().waitForEvent('page');
  await act();
  const tab = await opened;
  await expect(tab).toHaveURL(address);
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  await tab.close();
}

const drift = (page: Page) => note(page).evaluate((el) => {
  const lines = el.parentElement!.querySelector('.link-lines')!;
  const text = lines.firstElementChild!;
  const [a, b] = [getComputedStyle(el), getComputedStyle(text)];
  const looks = ['fontFamily', 'fontSize', 'fontWeight', 'fontVariantNumeric', 'letterSpacing', 'wordSpacing', 'lineHeight', 'paddingLeft', 'paddingRight', 'paddingTop', 'tabSize', 'textAlign', 'wordBreak', 'overflowWrap', 'whiteSpace'] as const;
  const box = el.getBoundingClientRect();
  const over = lines.getBoundingClientRect();
  return {
    looks: looks.filter((k) => a[k] !== b[k]),
    left: Math.round(over.left - box.left), top: Math.round(over.top - box.top), width: over.width - el.clientWidth,
    height: text.scrollHeight - el.scrollHeight, scroll: Math.round(over.top - text.getBoundingClientRect().top - el.scrollTop),
  };
});
const NO_DRIFT = { looks: [], left: 0, top: 0, width: 0, height: 0, scroll: 0 };

test.beforeEach(clearPadTabs);
test.afterEach(clearPadTabs);

test('scratch pad links: links are underlined where they are typed, and a click opens one', async ({ page, baseURL }) => {
  const body = [
    `Lab portal ${baseURL}/classes`,
    'Office hours zoom.us/j/98765432100.',
    'javascript:alert(1) hw1.pdf e.g. main.py',
    'Reading (wikipedia.org/wiki/Mercury_(planet)), prof.lee@northeastern.edu',
    `https://docs.google.com/document/d/${'x'.repeat(120)}/edit`,
    ...Array.from({ length: 25 }, (_, i) => `Line ${i + 1}`),
    'last one forms.gle/abc is here',
  ].join('\n');
  await seedNotes({ name: 'Notes', body });
  await page.context().route(/^https:\/\/(zoom\.us|forms\.gle)\//, (r) => r.fulfill({ contentType: 'text/html', body: '<p>stub</p>' }));
  await signIn(page);
  await openPad(page);

  await expect(underlined(page)).toHaveText([
    `${baseURL}/classes`, 'zoom.us/j/98765432100', 'wikipedia.org/wiki/Mercury_(planet)', 'prof.lee@northeastern.edu', `https://docs.google.com/document/d/${'x'.repeat(120)}/edit`, 'forms.gle/abc',
  ]);
  await atRest(page);
  expect(await drift(page)).toEqual(NO_DRIFT);

  await test.step('scrolled to the end, the underline stays on its link', async () => {
    await note(page).evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect.poll(() => drift(page)).toEqual(NO_DRIFT);
    await opens(page, () => tapOn(page, underlined(page).last()), 'https://forms.gle/abc');
  });

  await note(page).evaluate((el) => { el.scrollTop = 0; });
  await expect.poll(() => drift(page)).toEqual(NO_DRIFT);
  await proofShot(page, 'links-underlined');
  await opens(page, () => tapOn(page, underlined(page).nth(1)), 'https://zoom.us/j/98765432100');
  await expect(note(page)).toBeFocused();
  if (phone(page)) await expect(page.locator('.phone-keys')).toBeVisible();
  await expect(tools(page).getByRole('link')).toHaveText('zoom.us');

  await test.step('a click beside a link only moves the cursor', async () => {
    const opened: string[] = [];
    page.context().on('page', (p) => opened.push(p.url()));
    await tapOn(page, underlined(page).first(), 12);
    await expect(tools(page).getByRole('link')).toHaveText(new URL(baseURL!).host);
    expect(opened).toEqual([]);
  });

  if (!phone(page)) {
    await underlined(page).nth(1).evaluate((a) => a.getBoundingClientRect()).then((r) => page.mouse.move(r.x + 20, r.y + 8));
    await expect(note(page)).toHaveCSS('cursor', 'pointer');
    await expect(note(page)).toHaveAttribute('title', 'https://zoom.us/j/98765432100');
  }

  await page.context().setOffline(true);
  await expect(note(page)).toHaveAttribute('readonly', '');
  await expect(underlined(page)).toHaveCount(6);
  await expect(tools(page).getByRole('button')).toHaveCount(0);
  await page.context().setOffline(false);
  await expect(note(page)).toHaveValue(body);
  expect(await bodies()).toEqual([body]);
});

test('scratch pad links: “Not a link” turns off a word that was linked by accident', async ({ page }) => {
  await seedNotes({ name: 'First', body: '' }, { name: 'Second', body: 'forms.gle/abc' });
  await signIn(page);
  await openPad(page);
  await pad(page).getByRole('tab', { name: 'First' }).click();
  await expect(tools(page)).toHaveCount(0);
  await note(page).focus();
  const top = async () => Math.round((await note(page).boundingBox())!.y);
  if (phone(page)) await expect(page.locator('.phone-keys')).toBeVisible();
  await atRest(page);
  const before = await top();
  await note(page).pressSequentially('finish.hw.co');
  await expect(underlined(page)).toHaveText(['finish.hw.co']);
  await expect(tools(page)).toHaveAccessibleName('Link finish.hw.co');
  expect(await top()).toBe(before);
  await proofShot(page, 'link-by-accident');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await proofShot(page, 'link-by-accident-dark');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });

  const off = pad(page).getByRole('button', { name: 'Not a link' });
  await (phone(page) ? off.tap() : off.click());
  await expect(underlined(page)).toHaveCount(0);
  await expect(note(page)).toBeFocused();
  if (phone(page)) await expect(page.locator('.phone-keys')).toBeVisible();
  await proofShot(page, 'not-a-link');
  const marked = `f${PLAIN_MARK}inish.hw.co`;
  await note(page).pressSequentially(' and zoom.us');
  await expect(note(page)).toHaveValue(`${marked} and zoom.us`);
  await expect(underlined(page)).toHaveText(['zoom.us']);
  await expect.poll(bodies).toEqual([`${marked} and zoom.us`, 'forms.gle/abc']);

  await test.step('it stays off after a reload, and can be turned back on', async () => {
    await page.reload();
    await openPad(page);
    await expect(underlined(page)).toHaveText(['zoom.us']);
    await note(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 4));
    await pad(page).getByRole('button', { name: 'Make it a link' }).click();
    await expect(underlined(page)).toHaveText(['finish.hw.co', 'zoom.us']);
    await expect(note(page)).toHaveValue('finish.hw.co and zoom.us');
  });

  await test.step('deleting the word lets the next one be a link', async () => {
    await pad(page).getByRole('button', { name: 'Not a link' }).click();
    await note(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(13, 13));
    for (let i = 0; i < 13; i++) await page.keyboard.press('Backspace');
    await page.keyboard.type('forms.gle/x');
    await expect(underlined(page)).toHaveText(['forms.gle/x', 'zoom.us']);
  });

  await pad(page).getByRole('tab', { name: 'Second' }).click();
  await expect(underlined(page)).toHaveText(['forms.gle/abc']);
});

test('scratch pad links: with the keys down, a tap opens the link under the finger though the sheet then moves up', async ({ page }) => {
  test.skip(!phone(page), 'the keys are phone only');
  await seedNotes({ name: 'Notes', body: Array.from({ length: 12 }, (_, i) => `link zoom.us/j/${i}`).join('\n') });
  await page.context().route(/^https:\/\/zoom\.us\//, (r) => r.fulfill({ contentType: 'text/html', body: '<p>stub</p>' }));
  await signIn(page);
  await openPad(page);
  await expect(page.locator('.phone-keys')).toBeVisible();
  for (const n of [0, 3, 7]) {
    await note(page).blur();
    await expect(page.locator('.phone-keys')).toHaveCount(0);
    await opens(page, () => tapOn(page, underlined(page).nth(n)), `https://zoom.us/j/${n}`);
    await expect(page.locator('.phone-keys')).toBeVisible();
  }
  expect(page.context().pages()).toHaveLength(1);
});

test('scratch pad links: the keyboard can open a link and turn it off', async ({ page }) => {
  test.skip(phone(page), 'laptop keyboard');
  await seedNotes({ name: 'Notes', body: 'see zoom.us/j/1' });
  await page.context().route(/^https:\/\/zoom\.us\//, (r) => r.fulfill({ contentType: 'text/html', body: '<p>stub</p>' }));
  await signIn(page);
  await openPad(page);
  await expect(note(page)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Tab');
  await expect(tools(page).getByRole('link')).toBeFocused();
  await opens(page, () => page.keyboard.press('Enter'), 'https://zoom.us/j/1');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(underlined(page)).toHaveCount(0);
});
