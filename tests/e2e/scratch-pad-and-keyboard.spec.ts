import { expect, test, type Request } from '@playwright/test';
import { clearPadTabs, DEV_EMAIL, firstNote, phone, proofShot, pullSheet, signIn, startClean } from './helpers';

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
    const email = account.getByText(DEV_EMAIL);
    const signOut = account.getByRole('button', { name: 'Sign out' });
    await expect(email).toBeVisible();
    await expect(signOut).toBeVisible();
    const [e, s] = [(await email.boundingBox())!, (await signOut.boundingBox())!];
    expect(e.x + e.width).toBeLessThanOrEqual(s.x);
    expect(e.y).toBeLessThan(s.y + s.height);
    expect(s.y).toBeLessThan(e.y + e.height);
    await page.getByRole('button', { name: 'Create subscription link' }).click();
    await expect(page.locator('#ics .secret')).toContainText('/api/ics');
    await expect(page.getByRole('button', { name: /^Time zone/ })).toContainText(/New York.*Eastern Time, \d/);
  });
});

test('scratch pad: Undo brings back deleted text, Redo takes it away again', async ({ page }) => {
  const LIST = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n');
  await clearPadTabs();
  try {
    await signIn(page);
    await page.getByRole('button', { name: 'Scratch pad' }).click();
    const dialog = page.getByRole('dialog');
    const pad = dialog.getByLabel('Scratch pad');
    const undo = dialog.getByRole('button', { name: 'Undo typing' });
    const redo = dialog.getByRole('button', { name: 'Redo typing' });
    const saved = async (text: string) => {
      await expect(pad).toHaveValue(text);
      await expect.poll(firstNote).toBe(text);
    };
    await expect(undo).toHaveAttribute('aria-disabled', 'true');
    await pad.fill(LIST);
    await proofShot(page, 'pad-before-delete');

    await test.step('select everything, delete it, and undo', async () => {
      await pad.press('ControlOrMeta+a');
      if (phone(page)) await page.locator('.phone-keys [data-k="del"]').tap();
      else await pad.press('Backspace');
      await saved('');
      await proofShot(page, 'pad-text-deleted');
      if (phone(page)) await undo.tap();
      else await undo.click();
      await saved(LIST);
      await expect(pad).toBeFocused();
      if (phone(page)) await expect(page.locator('.phone-keys')).toBeVisible();
      await proofShot(page, 'pad-undone');
      await redo.click();
      await saved('');
      await expect(redo).toHaveAttribute('aria-disabled', 'true');
      await undo.click();
      await saved(LIST);
    });

    await test.step('the caret lands where the text came back, in view', async () => {
      await pad.evaluate((el: HTMLTextAreaElement) => {
        el.setSelectionRange(0, 'Line 1\nLine 2'.length);
      });
      if (phone(page)) await page.locator('.phone-keys [data-k="del"]').tap();
      else await pad.press('Backspace');
      await pad.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await undo.click();
      await expect(pad).toHaveValue(LIST);
      expect(await pad.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.scrollTop < 60])).toEqual(['Line 1\nLine 2'.length, true]);
    });

    if (!phone(page)) {
      await test.step('Ctrl+Z and Ctrl+Shift+Z do the same', async () => {
        await pad.press('End');
        await pad.pressSequentially('!!');
        const typed = await pad.inputValue();
        await pad.press('ControlOrMeta+z');
        await saved(LIST);
        await pad.press('ControlOrMeta+Shift+z');
        await saved(typed);
        await undo.click();
        await saved(LIST);
        await pad.press('ControlOrMeta+Shift+z');
        await saved(typed);
        await undo.click();
        await redo.click();
        await pad.press('ControlOrMeta+z');
        await saved(LIST);
      });
    }

    await test.step('each tab undoes its own text', async () => {
      const before = await pad.inputValue();
      await dialog.getByRole('button', { name: 'New tab' }).click();
      await expect(pad).toHaveValue('');
      await expect(undo).toHaveAttribute('aria-disabled', 'true');
      await dialog.getByRole('tab').first().click();
      await expect(pad).toHaveValue(before);
      await expect(undo).toHaveAttribute('aria-disabled', 'false');
    });
  } finally {
    await clearPadTabs();
  }
});
