import { expect, test } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { cleanWork, DEV_USER_ID, firstClassId, NY, phone, proofShot, pullSheet, service, signIn, startClean, WORK } from './helpers';

test.beforeEach(startClean);

test('Due soon drops what you mark done and gets it back when undone', async ({ page }) => {
  await cleanWork();
  const tomorrow = addDays(todayIn(NY), 1);
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'assignment', title: WORK, due_at: zonedToUtc(tomorrow, '23:59', NY).toISOString(), source: 'manual' });
  try {
    await signIn(page);
    const due = page.getByRole('region', { name: 'Due soon' });
    await due.getByRole('button', { name: new RegExp(WORK) }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark done' }).click();
    await expect(due.getByRole('button', { name: new RegExp(WORK) })).toHaveCount(0);

    // Undone from the calendar, it's back in Due soon.
    await page.goto(`/?view=day&date=${tomorrow}`);
    await page.getByRole('button', { name: new RegExp(`${WORK}.*done`) }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark not done' }).click();
    await page.goto(`/?view=month&date=${tomorrow}`);
    await expect(page.getByRole('region', { name: 'Due soon' }).getByRole('button', { name: new RegExp(WORK) })).toBeVisible();
  } finally {
    await cleanWork();
  }
});

test('project progress is set on its sheet, saved, and not an edit', async ({ page }) => {
  await cleanWork();
  const tomorrow = addDays(todayIn(NY), 1);
  const { data } = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: await firstClassId(), kind: 'project', title: WORK, due_at: zonedToUtc(tomorrow, '23:59', NY).toISOString(), source: 'manual', progress: 40 }).select('id').single();
  const progress = async () => (await service.from('coursework').select('progress, is_edited').eq('id', data!.id).single()).data;
  try {
    await signIn(page);
    await page.getByRole('region', { name: 'Due soon' }).getByRole('button', { name: new RegExp(WORK) }).click();
    const sheet = page.getByRole('dialog');
    const control = sheet.getByRole('group', { name: 'Progress' });
    await expect(sheet.locator('output.pc-value')).toHaveText('40%');
    await expect(control.getByRole('button', { pressed: true })).toHaveCount(4);
    // Two quick taps make one save: fill to 70%, then tap 70% again to step back to 60%.
    await control.getByRole('button', { name: '70%' }).click();
    await control.getByRole('button', { name: '70%' }).click();
    await expect(sheet.locator('output.pc-value')).toHaveText('60%');
    await expect.poll(progress).toEqual({ progress: 60, is_edited: false });
    // Closing right after a tap still saves it.
    await control.getByRole('button', { name: '100%' }).click();
    if (phone(page)) await pullSheet(page);
    else await sheet.getByRole('button', { name: 'Close' }).click();
    await expect.poll(progress).toEqual({ progress: 100, is_edited: false });
    await expect(sheet).toHaveCount(0);
    // Done, the sheet shows progress as a plain field instead.
    await page.goto(`/?view=day&date=${tomorrow}`);
    await page.getByRole('button', { name: new RegExp(WORK) }).first().click();
    await expect(sheet.locator('output.pc-value')).toHaveText('Finished');
    await sheet.getByRole('button', { name: 'Mark done' }).click();
    await expect(sheet).toHaveCount(0);
    await page.getByRole('button', { name: new RegExp(`${WORK}.*done`) }).first().click();
    await expect(sheet.getByRole('group', { name: 'Progress' })).toHaveCount(0);
    await expect(sheet.getByText('100%')).toBeVisible();
  } finally {
    await cleanWork();
  }
});

test('project progress on the class page: a failed save puts the saved value back', async ({ page }) => {
  await cleanWork();
  const classId = await firstClassId();
  const { data } = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: classId, kind: 'project', title: WORK, due_at: zonedToUtc(addDays(todayIn(NY), 3), '23:59', NY).toISOString(), source: 'manual', progress: 30 }).select('id').single();
  const progress = async () => (await service.from('coursework').select('progress').eq('id', data!.id).single()).data?.progress;
  try {
    await signIn(page);
    await page.goto(`/classes/${classId}`);
    await page.getByRole('region', { name: 'Coursework' }).getByRole('button', { name: new RegExp(WORK) }).click();
    const sheet = page.getByRole('dialog');
    const control = sheet.getByRole('group', { name: 'Progress' });
    await expect(sheet.locator('output.pc-value')).toHaveText('30%');
    // The write fails: the bar goes back to 30% and says so.
    await page.route('**/rest/v1/coursework*', (route) => route.request().method() === 'PATCH' ? route.fulfill({ status: 500, body: '{"message":"nope"}' }) : route.fallback());
    await control.getByRole('button', { name: '80%' }).click();
    await expect(sheet.getByRole('alert')).toHaveText(/Couldn’t save that/);
    await expect(sheet.locator('output.pc-value')).toHaveText('30%');
    // Back online it saves.
    await page.unroute('**/rest/v1/coursework*');
    await control.getByRole('button', { name: '50%' }).click();
    await expect(sheet.getByRole('alert')).toHaveCount(0);
    await expect.poll(progress).toBe(50);
  } finally {
    await cleanWork();
  }
});

test('project progress is shaded in pencil, one notch after another', async ({ page }) => {
  await cleanWork();
  const classId = await firstClassId();
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: classId, kind: 'project', title: WORK, due_at: zonedToUtc(addDays(todayIn(NY), 3), '23:59', NY).toISOString(), source: 'manual', progress: 25 }).throwOnError();
  try {
    await signIn(page);
    await page.goto(`/classes/${classId}`);
    await page.getByRole('region', { name: 'Coursework' }).getByRole('button', { name: new RegExp(WORK) }).click();
    const control = page.getByRole('dialog').getByRole('group', { name: 'Progress' });
    const shading = () => control.getByRole('button').evaluateAll((notches) => notches.map((el) => getComputedStyle(el, '::before').clipPath));
    const waits = () => control.getByRole('button').evaluateAll((notches) => notches.map((el) => Math.round(parseFloat(getComputedStyle(el, '::before').transitionDelay) * 1000)));
    const [full, half, bare] = ['inset(0px)', 'inset(0px 50% 0px 0px)', 'inset(0px 100% 0px 0px)'];
    await expect.poll(shading).toEqual([full, full, half, ...Array(7).fill(bare)]);
    await control.getByRole('button', { name: '70%' }).click();
    expect((await waits()).slice(2, 7)).toEqual([0, 45, 90, 135, 180]);
    await expect.poll(shading).toEqual([...Array(7).fill(full), ...Array(3).fill(bare)]);
    await proofShot(page, 'shaded-progress');
    await control.getByRole('button', { name: '40%' }).click();
    expect((await waits()).slice(4, 7)).toEqual([90, 45, 0]);
    await expect.poll(shading).toEqual([...Array(4).fill(full), ...Array(6).fill(bare)]);
    await expect.poll(async () => (await service.from('coursework').select('progress').eq('title', WORK).single()).data?.progress).toBe(40);

    await page.route('**/rest/v1/coursework*', (route) => route.request().method() === 'PATCH' ? route.fulfill({ status: 500, body: '{"message":"nope"}' }) : route.fallback());
    await control.getByRole('button', { name: '70%' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
    expect((await waits()).slice(4, 7)).toEqual([90, 45, 0]);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await control.getByRole('button', { name: '100%' }).click();
    expect(await waits()).toEqual(Array(10).fill(0));
  } finally {
    await cleanWork();
  }
});
