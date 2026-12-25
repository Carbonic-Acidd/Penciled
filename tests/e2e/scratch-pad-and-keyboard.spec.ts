import { expect, test, type Request } from '@playwright/test';
import { clearPadTabs, firstNote, phone, pullSheet, signIn, startClean } from './helpers';

test.beforeEach(startClean);

test('scratch pad: closed while newer text waits to save, the newest text is the one kept', async ({ page }) => {
  test.skip(phone(page), 'one width is enough');
  await clearPadTabs();
  const saving = (text: string) => (q: Request) => q.method() !== 'GET' && !!q.postData()?.includes(JSON.stringify(text));
  let releaseFirst = () => {};
  let releaseNewest = () => {};
  const first = new Promise<void>((r) => (releaseFirst = r));
  const newest = new Promise<void>((r) => (releaseNewest = r));
  await page.route('**/rest/v1/scratch_tabs*', async (r) => {
    if (saving('E2E buy')(r.request())) await first;
    if (saving('E2E buy milk')(r.request())) await newest;
    await r.fallback();
  });
  try {
    await signIn(page);
    await page.getByRole('button', { name: 'Scratch pad' }).click();
    const dialog = page.getByRole('dialog');
    const pad = dialog.getByLabel('Scratch pad');
    const sent = page.waitForRequest(saving('E2E buy'));
    await pad.fill('E2E buy');
    await sent;
    await pad.pressSequentially(' milk');
    const landed = page.waitForResponse((r) => saving('E2E buy')(r.request()));
    releaseFirst();
    await landed;
    await expect(dialog.getByRole('status')).toHaveText('Saving…');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    releaseNewest();
    await expect.poll(firstNote).toBe('E2E buy milk');
  } finally {
    await clearPadTabs();
  }
});

test('settings, scratch pad and keyboard add', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await signIn(page);

  await test.step('scratch pad saves as you type', async () => {
    if (phone(page)) await page.getByRole('button', { name: 'Scratch pad' }).click();
    else await page.getByRole('button', { name: 'Scratch pad' }).click();
    const pad = page.getByRole('dialog').getByLabel('Scratch pad');
    const before = await pad.inputValue();
    await pad.press('End');
    await pad.pressSequentially(' e2e');
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
    await pad.fill(before);
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
    if (phone(page)) await pullSheet(page);
    else await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  if (phone(page)) {
    await test.step('phone: the scratch pad types on the notebook keyboard and sits above it', async () => {
      await page.getByRole('button', { name: 'Scratch pad' }).tap();
      const pad = page.getByRole('dialog').getByLabel('Scratch pad');
      const keys = page.locator('.phone-keys');
      await expect(keys).toBeVisible();
      await expect(pad).toHaveAttribute('inputmode', 'none');
      const before = await pad.inputValue();
      for (const k of ['space', 'z', 'q', 'add', 'j']) await keys.locator(`[data-k="${k}"], [data-ch="${k}"]`).tap();
      // After a sentence end the keyboard capitalizes the next letter, like iOS.
      const zq = /[.!?]$/.test(before) ? 'Zq' : 'zq';
      await expect(pad).toHaveValue(new RegExp(`^${before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ${zq}\\nJ$`));
      await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
      const padBottom = (await pad.boundingBox())!.y + (await pad.boundingBox())!.height;
      expect(padBottom).toBeLessThanOrEqual((await keys.boundingBox())!.y);
      await pad.fill(before);
      await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Saved');
      await pullSheet(page);
      await expect(keys).toHaveCount(0);
    });
  }

  if (phone(page)) {
    await test.step('phone: the add sheet keyboard suggests a fix but never changes the typed word', async () => {
      await page.locator('.fab').tap();
      const keys = page.locator('.sketch-keys');
      for (const k of ['t', 'h', 'r']) await keys.locator(`[data-ch="${k}"]`).tap();
      // The fix is offered (so the word list has loaded) …
      await expect(keys.getByRole('group', { name: 'Suggestions' }).getByRole('button', { name: 'The', exact: true })).toBeVisible();
      // … but Space leaves the word as typed, and so does punctuation.
      await keys.locator('[data-k="space"]').tap();
      for (const k of ['t', 'h', 'r']) await keys.locator(`[data-ch="${k}"]`).tap();
      await keys.locator('[data-k="mode"]').tap();
      await keys.locator('[data-ch="."]').tap();
      await expect(page.getByLabel('Quick add')).toHaveValue('Thr thr.');
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
    });
  }

  if (!phone(page)) {
    await test.step('the add field turns off the system keyboard’s autocorrect', async () => {
      await page.keyboard.press('n');
      await expect(page.getByLabel('Quick add')).toHaveAttribute('autocorrect', 'off');
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    });
    await test.step('N opens the add sheet; only its × closes it', async () => {
      await page.keyboard.press('n');
      await expect(page.getByLabel('Quick add')).toBeFocused();
      await page.keyboard.press('Escape');
      await page.mouse.click(8, 8); // the backdrop
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });
  }

  await test.step('settings sections and the subscription link', async () => {
    await page.getByRole('link', { name: 'Settings' }).first().click();
    for (const name of ['Canvas', 'Other apps', 'Calendar subscription', 'Preferences', 'Account']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    await expect(page.locator('.settings-bar').getByRole('button')).toHaveCount(0);
    const account = page.locator('.setting-card', { has: page.getByRole('heading', { name: 'Account', exact: true }) });
    const email = account.getByText('dev@penciled.local');
    const signOut = account.getByRole('button', { name: 'Sign out' });
    await expect(email).toBeVisible();
    await expect(signOut).toBeVisible();
    const [e, s] = [(await email.boundingBox())!, (await signOut.boundingBox())!];
    expect(e.x + e.width).toBeLessThanOrEqual(s.x);
    expect(e.y).toBeLessThan(s.y + s.height);
    expect(s.y).toBeLessThan(e.y + e.height);
    await page.getByRole('button', { name: 'Create subscription link' }).click();
    await expect(page.locator('#ics .secret')).toContainText('/api/ics');
    await expect(page.getByLabel('Time zone')).toHaveValue('America/New_York');
  });
});
