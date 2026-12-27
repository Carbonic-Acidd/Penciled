import { expect, test, type Page } from '@playwright/test';
import { atRest, clearPadTabs, DEV_USER_ID, phone, proofShot, service, signIn } from './helpers';

const pad = (page: Page) => page.getByRole('dialog', { name: 'Scratch pad' });
const note = (page: Page) => pad(page).getByRole('textbox', { name: 'Scratch pad' });
const links = (page: Page) => pad(page).getByRole('list', { name: 'Links in this note' }).getByRole('link');
const openPad = (page: Page) => page.getByRole('button', { name: 'Scratch pad' }).filter({ visible: true }).click();
const bodies = async () => (await service.from('scratch_tabs').select('body').eq('user_id', DEV_USER_ID).order('created_at')).data?.map((t) => t.body);

async function seedNotes(...notes: { name: string; body: string }[]) {
  const { error } = await service.from('scratch_tabs').insert(notes.map((n, i) => ({
    ...n, color: null, id: crypto.randomUUID(), user_id: DEV_USER_ID, created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  })));
  expect(error).toBeNull();
}

async function opens(page: Page, act: () => Promise<unknown>, address: string) {
  const opened = page.context().waitForEvent('page');
  await act();
  const tab = await opened;
  await expect(tab).toHaveURL(address);
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  await tab.close();
}

test.beforeEach(clearPadTabs);
test.afterEach(clearPadTabs);

test('scratch pad links: a note’s links open in a new tab and the note stays as typed', async ({ page, baseURL }) => {
  const body = [
    `Lab portal ${baseURL}/classes`,
    'Office hours zoom.us/j/98765432100.',
    'javascript:alert(1) data:text/html,hi hw1.pdf e.g. main.py',
    'https://zoom.us@evil.example.com/login',
    'Reading (wikipedia.org/wiki/Mercury_(planet)), prof.lee@northeastern.edu',
    `https://docs.google.com/document/d/${'x'.repeat(120)}/edit`,
    'again zoom.us/j/98765432100',
  ].join('\n');
  await seedNotes({ name: 'Notes', body });
  await page.context().route(/^https:\/\/zoom\.us\//, (r) => r.fulfill({ contentType: 'text/html', body: '<p>stub</p>' }));
  await signIn(page);
  await openPad(page);

  await expect(links(page)).toHaveText([new URL(baseURL!).host, 'zoom.us', 'evil.example.com', 'wikipedia.org', 'prof.lee@northeastern.edu', 'docs.google.com']);
  expect(await links(page).evaluateAll((all) => all.map((a) => a.getAttribute('href')))).toEqual([
    `${baseURL}/classes`,
    'https://zoom.us/j/98765432100',
    'https://zoom.us@evil.example.com/login',
    'https://wikipedia.org/wiki/Mercury_(planet)',
    'mailto:prof.lee@northeastern.edu',
    `https://docs.google.com/document/d/${'x'.repeat(120)}/edit`,
  ]);
  await atRest(page);
  for (const link of await links(page).all()) {
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveAttribute('title', (await link.getAttribute('href'))!);
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await proofShot(page, 'scratch-pad-links');

  const zoom = links(page).nth(1);
  await expect(note(page)).toBeFocused();
  await opens(page, () => (phone(page) ? zoom.tap() : zoom.click()), 'https://zoom.us/j/98765432100');
  await expect(note(page)).toBeFocused();
  if (phone(page)) await expect(page.locator('.phone-keys')).toBeVisible();
  else await opens(page, () => links(page).first().click({ button: 'middle' }), `${baseURL}/classes`);
  await expect(note(page)).toHaveValue(body);
  expect(await bodies()).toEqual([body]);

  await page.context().setOffline(true);
  await expect(note(page)).toHaveAttribute('readonly', '');
  await expect(links(page)).toHaveCount(6);
  await page.context().setOffline(false);
});

test('scratch pad links: they follow the open note and wait for a pause in typing', async ({ page }) => {
  await seedNotes({ name: 'First', body: '' }, { name: 'Second', body: 'forms.gle/abc' });
  await signIn(page);
  await openPad(page);
  await pad(page).getByRole('tab', { name: 'First' }).click();
  await expect(note(page)).toBeVisible();
  await expect(pad(page).locator('.note-links')).toHaveCount(0);

  await pad(page).evaluate((el) => {
    const seen = new Set<string>();
    Object.assign(window, { seenLinks: seen });
    new MutationObserver(() => el.querySelectorAll('.note-links a').forEach((a) => seen.add(a.getAttribute('href')!)))
      .observe(el, { subtree: true, childList: true, attributes: true });
  });
  await note(page).pressSequentially('see zoom.com.au/j/55', { delay: 40 });
  await expect(links(page)).toHaveText(['zoom.com.au']);
  expect(await page.evaluate(() => [...(window as unknown as { seenLinks: Set<string> }).seenLinks])).toEqual(['https://zoom.com.au/j/55']);
  await proofShot(page, 'scratch-pad-links-typed');

  await pad(page).getByRole('tab', { name: 'Second' }).click();
  await expect(links(page)).toHaveText(['forms.gle']);
  await pad(page).getByRole('tab', { name: 'First' }).click();
  await expect(links(page)).toHaveText(['zoom.com.au']);
  await note(page).focus();
  await note(page).fill('nothing to open');
  await expect(pad(page).locator('.note-links')).toHaveCount(0);
  await expect.poll(bodies).toEqual(['nothing to open', 'forms.gle/abc']);
});

test('scratch pad links: the note stays put, with the typed line in view, when the first link shows up', async ({ page }) => {
  const long = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n');
  await seedNotes({ name: 'Notes', body: `${long}\n` });
  await signIn(page);
  await openPad(page);
  await expect(note(page)).toBeFocused();
  if (phone(page)) await expect(page.locator('.phone-keys')).toBeVisible();
  await atRest(page);
  const top = async () => Math.round((await note(page).boundingBox())!.y);
  const before = await top();
  await note(page).pressSequentially('zoom.us/j/1');
  await expect(links(page)).toHaveCount(1);
  expect(await top()).toBe(before);
  expect(await note(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThanOrEqual(1);
  await note(page).fill('plain');
  await expect(pad(page).locator('.note-links')).toHaveCount(0);
  expect(await top()).toBe(before);
});
