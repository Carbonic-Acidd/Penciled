import { expect, test } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { cleanWork, CS_ID, DEV_USER_ID, item, NY, openAddSheet, phone, proofShot, pullSheet, service, signIn, startClean, swipeAcross, TITLE, WORK } from './helpers';

test.beforeEach(startClean);

test('phone popups close by swiping their top down; the add sheet and the laptop keep the ×', async ({ page }) => {
  await signIn(page);
  const sheet = page.getByRole('dialog');
  const close = sheet.getByRole('button', { name: 'Close' });
  await page.getByRole('button', { name: 'Scratch pad' }).click();
  await expect(sheet.getByRole('status')).toHaveText('Saved');
  await proofShot(page, 'sheet-open');

  if (!phone(page)) {
    await expect(close).toBeVisible();
    await pullSheet(page);
    await expect(sheet).toBeVisible();
    await close.click();
    await expect(sheet).toHaveCount(0);
    return;
  }

  expect((await close.boundingBox())!.width).toBeLessThanOrEqual(1);
  await test.step('a short, slow pull springs back', async () => {
    await pullSheet(page, { by: 60, slow: true });
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveCSS('transform', 'none');
  });
  await test.step('a short flick closes it', async () => {
    await pullSheet(page, { by: 60 });
    await expect(sheet).toHaveCount(0);
    await expect(page.locator('.modal-backdrop')).toHaveCount(0);
  });
  await test.step('a long, slow pull closes it', async () => {
    await page.getByRole('button', { name: 'Scratch pad' }).click();
    await expect(sheet.getByRole('status')).toHaveText('Saved');
    await pullSheet(page, { slow: true });
    await expect(sheet).toHaveCount(0);
    await proofShot(page, 'sheet-closed');
  });
  await test.step('a keyboard still reaches the ×, shown while focused', async () => {
    await page.getByRole('button', { name: 'Scratch pad' }).click();
    await expect(sheet.getByRole('status')).toHaveText('Saved');
    for (const next of [sheet.getByRole('button', { name: 'Add the highlighted text' }), sheet.getByRole('button', { name: 'Undo typing' }), sheet.getByRole('button', { name: 'Redo typing' }), close]) {
      await page.keyboard.press('Tab');
      await expect(next).toBeFocused();
    }
    expect((await close.boundingBox())!.width).toBeGreaterThan(30);
    await page.keyboard.press('Enter');
    await expect(sheet).toHaveCount(0);
  });
  await test.step('the add sheet keeps its × and does not swipe', async () => {
    await openAddSheet(page);
    await expect(close).toBeVisible();
    await pullSheet(page);
    await expect(sheet).toBeVisible();
    await close.click();
    await expect(sheet).toHaveCount(0);
  });
});

test('laptop: Escape closes a popup', async ({ page }) => {
  test.skip(phone(page), 'keyboard only');
  await signIn(page);
  const sheet = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Scratch pad' }).click();
  await expect(sheet.getByRole('status')).toHaveText('Saved');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('phone: opening the add sheet never scrolls the page behind it', async ({ page }) => {
  test.skip(!phone(page), 'phone only');
  await signIn(page);
  // Room to scroll, whatever this month holds.
  const y = await page.evaluate(() => {
    document.body.style.minHeight = '3000px';
    window.scrollTo({ top: 200, behavior: 'instant' });
    return window.scrollY;
  });
  expect(y).toBe(200);
  await openAddSheet(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
  // As iOS does to reveal a focused field: put back.
  await page.evaluate(() => window.scrollBy({ top: 300, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
  await page.getByRole('dialog', { name: 'Add' }).getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog', { name: 'Add' })).toBeHidden();
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
});

test('an open event popup keeps the calendar on its day until it closes', async ({ page }) => {
  const today = todayIn(NY);
  const { error } = await service.from('events').insert({ user_id: DEV_USER_ID, title: TITLE, starts_at: zonedToUtc(today, '16:00', NY).toISOString(), duration_minutes: 60 });
  expect(error).toBeNull();
  await signIn(page);
  await page.goto(`/?view=day&date=${today}`);
  const url = page.url();
  const popup = page.getByRole('dialog', { name: TITLE });
  await item(page, TITLE).getByText(TITLE).click();
  await expect(popup).toBeVisible();

  const turn = async (back: boolean, on = popup) => {
    if (phone(page)) await swipeAcross(page, on, back ? 0.7 : -0.7);
    else await page.keyboard.press(back ? 'ArrowLeft' : 'ArrowRight');
  };
  for (const back of [false, true]) {
    if (!phone(page)) await page.mouse.click(5, 5);
    await turn(back);
    await page.waitForTimeout(100);
    expect(page.url()).toBe(url);
    await expect(popup).toBeVisible();
  }
  await test.step('the browser’s own swipe-to-go-back is off too, and only while it is open', async () => {
    await expect(page.locator('html')).toHaveCSS('overscroll-behavior-x', 'none');
    await expect(page.locator('.modal')).toHaveCSS('overscroll-behavior-x', 'auto');
  });
  await proofShot(page, 'popup-after-swipe');

  if (phone(page)) await pullSheet(page);
  else await popup.getByRole('button', { name: 'Close' }).click();
  await expect(popup).toHaveCount(0);
  await expect(page.locator('html')).toHaveCSS('overscroll-behavior-x', 'auto');
  await turn(false, page.locator('.cal-h1'));
  await expect(page).not.toHaveURL(url);
  await startClean();
});

test('an event’s notes keep each bullet on its own line', async ({ page }) => {
  const notes = 'Door code is 4412\n• Bring the cake\n• Candles\n• Paper plates and enough forks for everyone on the list';
  const today = todayIn(NY);
  await service.from('events').insert({ user_id: DEV_USER_ID, title: `${TITLE} party`, starts_at: zonedToUtc(today, '12:00', NY).toISOString(), notes });
  await signIn(page);
  await page.goto(`/?view=day&date=${today}`);
  await item(page, `${TITLE} party`).first().click();
  const shown = page.getByRole('dialog').locator('.field', { hasText: 'Notes' }).locator('.field-value');
  await expect(shown).toBeVisible();
  expect(await shown.evaluate((el: HTMLElement) => el.innerText)).toBe(notes);
  await proofShot(page, 'notes-popup');
});

test('a final after the last day of class keeps its class’s color and name', async ({ page }) => {
  const cls = (await service.from('classes').select('name, color, end_date').eq('id', CS_ID).single().throwOnError()).data!;
  const date = addDays(cls.end_date, 9);
  await cleanWork();
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: CS_ID, kind: 'exam', title: `${WORK} final`, due_at: zonedToUtc(date, '10:00', NY).toISOString(), duration_minutes: 120 }).throwOnError();
  try {
    await signIn(page);
    await page.goto(`/?view=day&date=${date}`);
    const final = item(page, `${WORK} final`);
    await expect(final).toBeVisible();
    await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0);
    await proofShot(page, 'final-day');
    expect(await final.evaluate((el) => el.style.getPropertyValue('--c'))).toBe(cls.color);
    await final.getByText(`${WORK} final`).click();
    await expect(page.getByRole('dialog').getByRole('link', { name: cls.name })).toBeVisible();
    await proofShot(page, 'final-popup');
  } finally {
    await cleanWork();
  }
});

test('going Back closes an item’s sheet, and it stays closed when its month comes round again', async ({ page }) => {
  const day = '2035-03-14';
  const { data: event } = await service.from('events')
    .insert({ user_id: DEV_USER_ID, title: TITLE, starts_at: zonedToUtc(day, '16:00', NY).toISOString(), duration_minutes: 60 }).select('id').single().throwOnError();
  await signIn(page);
  await page.goto('/?view=month&date=2035-02-01');
  const next = page.getByRole('button', { name: 'Next', exact: true });
  const shown = page.locator('.chip, .agenda-item', { hasText: TITLE });
  const sheet = page.getByRole('dialog', { name: TITLE });
  await next.click();
  if (phone(page)) await page.locator(`[data-date="${day}"]`).click();
  await shown.click();
  await expect(sheet).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/date=2035-02-01/);
  await expect(sheet).toHaveCount(0);
  await next.click();
  await expect(page).toHaveURL(/date=2035-03-01/);
  await expect(page.locator(`[data-date="${day}"] [data-item-id="${event.id}"]`)).toBeVisible();
  await proofShot(page, 'month-came-round');
  await expect(sheet).toHaveCount(0);
  await startClean();
});

test('a quick add that lands while another item’s sheet is open leaves that sheet open', async ({ page }) => {
  const day = todayIn(NY);
  await service.from('events').insert({ user_id: DEV_USER_ID, title: TITLE, starts_at: zonedToUtc(day, '16:00', NY).toISOString(), duration_minutes: 60 }).throwOnError();
  let land = () => {};
  const held = new Promise<void>((resolve) => (land = resolve));
  await page.route('**/api/quick-add', async (route) => {
    await held;
    await route.continue();
  });
  await signIn(page);
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill(`${TITLE} lunch today at 8pm`);
  await page.getByLabel('Quick add').press('Enter');
  await expect(page.getByLabel('Quick add')).toHaveCount(0);
  const sheet = page.getByRole('dialog', { name: TITLE, exact: true });
  await page.locator('.chip, .agenda-item', { hasText: TITLE }).first().click();
  await expect(sheet).toBeVisible();
  land();
  await expect(page).toHaveURL(new RegExp(`date=${day}`));
  await page.waitForTimeout(500);
  await expect(sheet).toBeVisible();
  await startClean();
});
