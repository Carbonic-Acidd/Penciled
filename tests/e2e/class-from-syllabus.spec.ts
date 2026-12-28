import { expect, test } from '@playwright/test';
import { makePdf } from '../fixtures/make-pdf';
import { DEV_USER_ID, phone, proofShot, service, signIn, startClean } from './helpers';

test.beforeEach(startClean);

test('new class from its syllabus: a reading screen until the form opens filled in, Save attaches the file and queues its dates', async ({ page }) => {
  const NAME = 'ZZZZ 9999 E2E Physics';
  const cleanup = async () => {
    const { data } = await service.from('classes').select('id').eq('user_id', DEV_USER_ID).eq('name', NAME);
    for (const { id } of data ?? []) await service.storage.from('syllabi').remove([`${DEV_USER_ID}/${id}/e2e-syllabus.pdf`]);
    await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME); // cascades its patterns and review items
  };
  await cleanup();
  const pdf = makePdf([
    `${NAME} - Spring 2027`, 'Instructor: Dr. Test Person', 'Email: t.person@example.edu',
    'Lectures: MWF 10:30-11:35am in Snell Library 108', 'Office Hours: Thursdays 3-4pm in Dana 112', 'Midterm 1: February 18 at 6:00pm',
  ]);
  try {
    await signIn(page);
    // Dropped (here: chosen) on the Classes page's syllabus tile, it's read on a reading screen (the read is held here),
    // with no form to fill yet; once read, the New class form opens filled in.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/syllabus-draft', async (r) => (await held, r.fallback()));
    await page.goto('/classes');
    await page.locator('.notebook-add input[type=file]').setInputFiles({ name: 'e2e-syllabus.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) });
    await expect(page).toHaveURL(/\/classes\/new\?semester=/);
    await expect(page.getByRole('status').filter({ hasText: 'Reading e2e-syllabus.pdf…' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'New class' })).toBeVisible();
    await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    release();
    await expect(page.locator('.syllabus-drop-status')).toContainText('Filled in from e2e-syllabus.pdf');
    await expect(page.locator('.syllabus-reading-screen')).toHaveCount(0);
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(NAME);
    await expect(page.getByPlaceholder('Building and room')).toHaveValue('Snell Library 108');
    await expect(page.getByLabel('Teacher’s name')).toHaveValue('Dr. Test Person');
    await expect(page.getByRole('group', { name: 'Office hours 1' }).getByLabel('Location')).toHaveValue('Dana 112');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
    // On phones the class details start folded behind a Details row.
    if (phone(page)) await page.getByRole('button', { name: /Details/ }).click();
    await expect(page.getByRole('link', { name: 'e2e-syllabus.pdf' })).toBeVisible();
    const { data: cls } = await service.from('classes').select('id, class_patterns(kind, weekdays)').eq('user_id', DEV_USER_ID).eq('name', NAME).single();
    expect(cls!.class_patterns).toEqual(expect.arrayContaining([{ kind: 'meeting', weekdays: [1, 3, 5] }, { kind: 'office_hours', weekdays: [4] }]));
    // The exam goes to the review list in the background, never straight onto the calendar.
    await expect.poll(async () => (await service.from('review_items').select('kind').eq('class_id', cls!.id).eq('source', 'syllabus')).data?.map((r) => r.kind)).toEqual(['coursework_new']);
    // Back on Classes, its notebook shows the course code over the title.
    await page.getByRole('link', { name: 'Classes', exact: true }).first().click();
    await expect(page.locator('a.notebook', { hasText: 'E2E Physics' })).toContainText('ZZZZ 9999');
  } finally {
    await cleanup();
  }
});

test('new class from its syllabus: a PDF that can’t be read opens the empty form with the reason', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/syllabus-draft', (r) => r.fulfill({ status: 500, json: { error: 'boom' } }));
  await page.goto('/classes');
  await page.locator('.notebook-add input[type=file]').setInputFiles({ name: 'e2e-unreadable.pdf', mimeType: 'application/pdf', buffer: Buffer.from(makePdf(['Nothing here'])) });
  await expect(page.locator('.syllabus-drop-status')).toContainText('Couldn’t read that PDF');
  await expect(page.locator('.syllabus-reading-screen')).toHaveCount(0);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  const { data } = await service.storage.from('syllabi').list(`${DEV_USER_ID}/drafts`);
  for (const d of data ?? []) {
    const { data: files } = await service.storage.from('syllabi').list(`${DEV_USER_ID}/drafts/${d.name}`);
    if (files?.some((f) => f.name === 'e2e-unreadable.pdf')) await service.storage.from('syllabi').remove([`${DEV_USER_ID}/drafts/${d.name}/e2e-unreadable.pdf`]);
  }
});

test('new class from its syllabus: Cancel on the reading screen goes back to Classes without asking, even as the read lands', async ({ page }) => {
  await signIn(page);
  const dialogs: string[] = [];
  page.on('dialog', (d) => (dialogs.push(d.message()), void d.dismiss()));
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/syllabus-draft', async (r) => (await held, r.fallback()));
  await page.goto('/classes');
  const asked = page.waitForRequest('**/api/syllabus-draft'); // the upload is done once the read is asked for
  await page.locator('.notebook-add input[type=file]').setInputFiles({ name: 'e2e-cancel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(makePdf(['ZZZZ 9998 E2E Cancel'])) });
  await asked;
  await expect(page.getByRole('status').filter({ hasText: 'Reading e2e-cancel.pdf…' })).toBeVisible();
  // Read and filled behind the screen, the check is being stamped on: nothing was typed yet, so Cancel doesn't ask.
  release();
  await expect(page.locator('.syllabus-reading-screen.done')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/classes$/);
  expect(dialogs).toEqual([]);
  const { data } = await service.storage.from('syllabi').list(`${DEV_USER_ID}/drafts`);
  for (const d of data ?? []) await service.storage.from('syllabi').remove([`${DEV_USER_ID}/drafts/${d.name}/e2e-cancel.pdf`]);
});

test('new class form: Save and a second PDF wait while a syllabus is being read, so the syllabus is never left behind', async ({ page }) => {
  const NAME = 'ZZZZ 9997 E2E Chemistry';
  const cleanup = async () => {
    const { data } = await service.from('classes').delete().eq('user_id', DEV_USER_ID).like('name', 'ZZZZ 9997%').select('syllabus_path');
    const paths = (data ?? []).flatMap((c) => c.syllabus_path ?? []);
    if (paths.length) await service.storage.from('syllabi').remove(paths);
  };
  await cleanup();
  const pdf = makePdf([`${NAME} - Spring 2027`, 'Lectures: MWF 10:30-11:35am in Snell Library 108', 'Midterm 1: February 18 at 6:00pm']);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;
  try {
    await signIn(page);
    await page.route('**/api/syllabus-draft', async (r) => (reads++, await held, r.fallback()));
    await page.goto('/classes/new');
    const asked = page.waitForRequest('**/api/syllabus-draft');
    await page.locator('.syllabus-drop input[type=file]').setInputFiles({ name: 'e2e-chemistry.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) });
    await asked;
    await page.locator('.syllabus-drop').evaluate((tile) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['%PDF-1.4'], 'e2e-second.pdf', { type: 'application/pdf' }));
      tile.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    });
    await expect(page.locator('.syllabus-drop-status')).toContainText('Reading e2e-chemistry.pdf');
    await page.getByLabel('Name', { exact: true }).fill('ZZZZ 9997 typed');
    await page.getByRole('button', { name: 'Tuesday', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await page.getByLabel('Name', { exact: true }).press('Enter');
    await expect(page).toHaveURL(/\/classes\/new/);
    await proofShot(page, 'save-waits');
    release();
    await expect(page.locator('.syllabus-drop-status')).toContainText('Filled in from e2e-chemistry.pdf');
    expect(reads).toBe(1);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
    const { data: cls } = await service.from('classes').select('syllabus_path').eq('user_id', DEV_USER_ID).eq('name', NAME).single();
    expect(cls!.syllabus_path).toContain('e2e-chemistry.pdf');
  } finally {
    release();
    await cleanup();
  }
});
