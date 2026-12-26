import { expect, test } from '@playwright/test';
import { makePdf } from '../fixtures/make-pdf';
import { DEV_USER_ID, firstClassId, phone, service, signIn, startClean } from './helpers';

test.beforeEach(startClean);

test('class page: a new syllabus replaces the old file, and deleting the class removes it', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  const NAME = 'ZZZZ 9996 E2E Files';
  const files = async (id: string) => (await service.storage.from('syllabi').list(`${DEV_USER_ID}/${id}`)).data!.map((f) => f.name);
  const cleanup = async () => {
    const { data } = await service.from('classes').select('id').eq('user_id', DEV_USER_ID).eq('name', NAME);
    for (const { id } of data ?? []) {
      const names = await files(id);
      if (names.length) await service.storage.from('syllabi').remove(names.map((n) => `${DEV_USER_ID}/${id}/${n}`));
    }
    await service.from('classes').delete().eq('user_id', DEV_USER_ID).eq('name', NAME);
  };
  await cleanup();
  const { data: sem } = await service.from('semesters').select('id, start_date, end_date').eq('user_id', DEV_USER_ID).order('start_date', { ascending: false }).limit(1).single();
  const { data: cls } = await service.from('classes').insert({ user_id: DEV_USER_ID, semester_id: sem!.id, name: NAME, start_date: sem!.start_date, end_date: sem!.end_date }).select('id').single();
  await page.route('**/api/syllabus', (r) => r.fulfill({ json: { exams: 0, coursework: 0, officeHours: 0, contact: false, duplicates: 0, skipped: 0 } }));
  const pdf = Buffer.from(makePdf([NAME]));
  try {
    await signIn(page);
    await page.goto(`/classes/${cls!.id}`);
    if (phone(page)) await page.getByRole('button', { name: /Details/ }).click();
    const upload = page.locator('.syllabus-upload input[type=file]');
    await upload.setInputFiles({ name: 'first.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect(page.getByRole('link', { name: 'first.pdf' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Found' })).toBeVisible();
    await upload.setInputFiles({ name: 'second.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect(page.getByRole('link', { name: 'second.pdf' })).toBeVisible();
    await expect.poll(() => files(cls!.id)).toEqual(['second.pdf']);

    await page.goto(`/classes/${cls!.id}/edit`);
    await page.getByRole('button', { name: 'Delete class' }).click();
    await expect(page).toHaveURL(/\/classes$/);
    await expect.poll(() => files(cls!.id)).toEqual([]);
  } finally {
    await cleanup();
  }
});

test('a syllabus over 10 MB is refused with the reason before it uploads, on Classes and on the class page', async ({ page }) => {
  await signIn(page);
  const uploads: string[] = [];
  page.on('request', (r) => void (r.url().includes('/storage/v1/object/syllabi') && uploads.push(r.url())));
  const big = { name: 'e2e-big.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) };
  await page.goto('/classes');
  await page.locator('.notebook-add input[type=file]').setInputFiles(big);
  await expect(page.locator('.syllabus-drop-status')).toContainText('over 10 MB');
  await page.goto(`/classes/${await firstClassId()}`);
  await page.locator('.syllabus-upload input[type=file]').setInputFiles(big);
  await expect(page.locator('.syllabus-upload [role=status]')).toContainText('over 10 MB');
  expect(uploads).toEqual([]);
});
