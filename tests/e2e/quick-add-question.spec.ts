import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, MATH_ID, NY, openAddSheet, phone, proofShot, pullSheet, service, signIn, startClean, TITLE } from './helpers';

const SECOND_TAP_MS = 450;
const LONG = `${TITLE} about the ethics of autonomous vehicles in crowded cities`;
const tomorrow = () => addDays(todayIn(NY), 1);
const EMPTY_DAY = () => addDays(todayIn(NY), 70);

const clean = async () => {
  await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
};
const events = async () => (await service.from('events').select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID).throwOnError()).count;

async function ask(page: Page, sentence: string) {
  await openAddSheet(page);
  await page.getByLabel('Quick add').fill(sentence);
  await page.getByLabel('Quick add').press('Enter');
}
const card = (page: Page) => page.locator('.answer-card');

test.beforeEach(async () => {
  await startClean();
  await clean();
  const at = (time: string) => zonedToUtc(tomorrow(), time, NY).toISOString();
  await service.from('events').insert([
    { user_id: DEV_USER_ID, title: `${TITLE} dentist`, starts_at: at('07:00'), duration_minutes: 45, location: '40 Park St' },
    { user_id: DEV_USER_ID, title: LONG, starts_at: at('17:30'), duration_minutes: 60, color: '#0d9488' },
  ]).throwOnError();
  await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: MATH_ID, kind: 'assignment', title: `${TITLE} problem set`, due_at: at('23:59') }).throwOnError();
});
test.afterEach(clean);

test('quick-add question: a card answers, adds nothing, and opens what is tapped', async ({ page }) => {
  await signIn(page);
  const before = await events();
  await ask(page, 'what do i have tomorrow');
  await expect(card(page)).toBeFocused();
  await expect(card(page).getByRole('heading', { level: 2 })).toContainText('Tomorrow');
  await expect(card(page).getByRole('listitem').filter({ hasText: `${TITLE} dentist` })).toContainText('until 7:45am, 40 Park St');
  await expect(card(page).getByRole('listitem').last()).toContainText('Assignment due, MATH 2331');
  await expect(page.locator('.toast')).toHaveCount(0);
  await proofShot(page, 'question-day');
  expect(await events()).toBe(before);
  expect((await service.from('quick_add_requests').select('id').eq('user_id', DEV_USER_ID).is('result', null)).data).toEqual([]);

  await card(page).getByRole('button', { name: `${TITLE} dentist` }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: `${TITLE} dentist` })).toBeVisible();
  await proofShot(page, 'question-opened');
});

test('quick-add question: a card says when a day is empty and closes every way', async ({ page }) => {
  await signIn(page);
  const [, month, day] = EMPTY_DAY().split('-').map(Number);
  await ask(page, `do i have anything on ${month}/${day}?`);
  await expect(card(page)).toContainText('Nothing on ');
  await proofShot(page, 'question-nothing');
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(phone(page) ? page.locator('.fab') : page.getByRole('button', { name: /Add anything/ })).toBeFocused();

  await ask(page, 'am i free tomorrow at 7:15am');
  await expect(card(page).getByRole('heading', { level: 2 })).toContainText('Not free tomorrow at 7:15am');
  await proofShot(page, 'question-free');
  await page.mouse.click(page.viewportSize()!.width - 20, 20);
  await expect(card(page)).toHaveCount(0);
  await page.waitForTimeout(SECOND_TAP_MS);

  await ask(page, 'what do i have this week');
  await expect(card(page)).toBeVisible();
  await proofShot(page, 'question-week');
  if (phone(page)) await pullSheet(page);
  else await card(page).getByRole('button', { name: 'Close' }).click();
  await expect(card(page)).toHaveCount(0);
});

test('quick-add question: one that can’t be answered comes back, offline too, and is never queued', async ({ page, context }) => {
  await signIn(page);
  const before = await events();
  await ask(page, 'what should i wear tomorrow?');
  await expect(page.getByRole('alert')).toHaveText('Penciled can’t answer that one, so nothing was added.');
  await expect(page.getByLabel('Quick add')).toHaveValue('what should i wear tomorrow?');

  await context.setOffline(true);
  await page.getByLabel('Quick add').fill('what do i have tomorrow');
  await page.getByLabel('Quick add').press('Enter');
  await expect(page.getByRole('alert')).toHaveText('You’re offline. Ask again once you’re back online.');
  await expect(page.getByLabel('Quick add')).toHaveValue('what do i have tomorrow');
  await expect(page.getByText('Waiting to add')).toHaveCount(0);
  await proofShot(page, 'question-offline');
  await context.setOffline(false);
  await expect(async () => {
    await page.getByLabel('Quick add').press('Enter');
    await expect(card(page)).toBeVisible({ timeout: 2000 });
  }).toPass();
  expect(await events()).toBe(before);
});

test('quick-add question: a connection lost on the way brings the question back', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/quick-add', (route) => route.abort());
  await ask(page, 'what do i have tomorrow');
  await expect(page.getByRole('alert')).toHaveText('You’re offline. Ask again once you’re back online.');
  await expect(page.getByLabel('Quick add')).toHaveValue('what do i have tomorrow');
  await expect(page.getByText('Waiting to add')).toHaveCount(0);
});
