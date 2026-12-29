import { expect, test, type Page } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { atRest, DEV_USER_ID, NY, proofShot, service, signIn, startClean, TITLE } from './helpers';

const today = todayIn(NY);
const MONDAY = addDays(today, (8 - weekdayOf(today)) % 7);
const FREE_DAY = addDays(today, 200);
const line = (page: Page) => page.locator('.day-ruler-line');
const blocks = (page: Page) => page.locator('.day-ruler-block');
const pencil = (page: Page) => page.locator('.day-ruler-pencil');
const closed = (page: Page) => page.locator('.day-ruler.closed');
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const top = async (page: Page, name: string) => (await field(page, name).boundingBox())!.y;
const addEvent = async (row: { starts_at: string; duration_minutes: number; repeat?: string; weekdays?: number[]; title?: string }) =>
  (await service.from('events').insert({ user_id: DEV_USER_ID, title: TITLE, ...row }).select('id').single().throwOnError()).data.id as string;
const at = (date: string, time: string) => zonedToUtc(date, time, NY).toISOString();
const showTypes = (hidden_types: string[]) => service.from('profiles').update({ hidden_types }).eq('user_id', DEV_USER_ID).throwOnError();

const seededTrip = () => service.from('events').select('id, starts_at').eq('user_id', DEV_USER_ID).eq('title', 'Weekend trip').single().throwOnError();
const moveTrip = (id: string, starts_at: string) => service.from('events').update({ starts_at }).eq('id', id).throwOnError();
let trip: { id: string; starts_at: string };

test.beforeEach(async () => {
  await startClean();
  trip = (await seededTrip()).data;
  await moveTrip(trip.id, at(addDays(FREE_DAY, 30), '09:00'));
});
test.afterEach(async () => {
  await moveTrip(trip.id, trip.starts_at);
  await startClean();
  await showTypes([]);
});

test('event form: shows the picked day, says what the new time overlaps, and still saves it', async ({ page }) => {
  await signIn(page);
  await page.goto(`/events/new?date=${MONDAY}&start=16:00&end=17:00`);
  await field(page, 'Title').fill(TITLE);
  await expect(blocks(page)).toHaveText(['MATH 2331', 'CS 3500']);
  await expect(line(page)).toBeEmpty();
  await expect(page.getByRole('img', { name: /MATH 2331, 10:30am to 11:35am; CS 3500, 11:45am to 1:25pm/ })).toBeVisible();

  await test.step('moving the time moves the pencil, and nothing else on the page', async () => {
    await field(page, 'Start').focus();
    await atRest(page);
    const [startAt, repeatAt] = [await top(page, 'Start'), (await page.getByRole('group', { name: 'Repeat' }).boundingBox())!.y];
    const before = (await pencil(page).boundingBox())!.x;
    await field(page, 'Start').fill('13:00');
    await expect(line(page)).toHaveText('Overlaps CS 3500, 11:45am–1:25pm');
    await expect(page.getByRole('status').filter({ hasText: 'Overlaps CS 3500' })).toHaveCount(1);
    await atRest(page);
    expect((await pencil(page).boundingBox())!.x).toBeLessThan(before);
    expect(await top(page, 'Start')).toBe(startAt);
    expect((await page.getByRole('group', { name: 'Repeat' }).boundingBox())!.y).toBe(repeatAt);
    await proofShot(page, 'event-day-overlap');
    await field(page, 'Start').fill('11:00');
    await expect(line(page)).toHaveText('Overlaps MATH 2331 and CS 3500');
    await field(page, 'Start').fill('13:25');
    await expect(line(page)).toBeEmpty();
  });

  await test.step('a cleared time or an end before the start claims nothing', async () => {
    await field(page, 'Start').fill('');
    await expect(pencil(page)).toHaveCount(0);
    await expect(blocks(page)).toHaveCount(2);
    await field(page, 'Start').fill('13:00');
    await field(page, 'End').fill('12:00');
    await expect(pencil(page)).toHaveCount(0);
    await expect(line(page)).toBeEmpty();
    await field(page, 'End').fill('14:00');
    await expect(line(page)).toHaveText(/^Overlaps CS 3500/);
  });

  await test.step('a free day shows nothing, and the date field stays put', async () => {
    const dateAt = await top(page, 'Date');
    await field(page, 'Date').fill(FREE_DAY);
    await expect(closed(page)).toHaveCount(1);
    await atRest(page);
    expect((await page.locator('.day-ruler').boundingBox())!.height).toBe(0);
    expect(await top(page, 'Date')).toBe(dateAt);
    await field(page, 'Date').fill('0002-01-01');
    await expect(closed(page)).toHaveCount(1);
    await field(page, 'Date').fill(MONDAY);
    await expect(line(page)).toHaveText(/^Overlaps CS 3500/);
  });

  await test.step('a weekly event names the one day it checked', async () => {
    await page.getByRole('button', { name: 'Weekly', exact: true }).click();
    await expect(line(page)).toHaveText(/^Mon, \w+ \d+ overlaps CS 3500/);
    await proofShot(page, 'event-day-weekly');
    await field(page, 'Starts').fill(FREE_DAY);
    await expect(closed(page)).toHaveCount(1);
    await expect(page.locator('.day-ruler [role=status]')).toBeEmpty();
    await page.waitForTimeout(1_000);
    await expect(page.locator('.day-ruler [role=status]')).toBeEmpty();
    await field(page, 'Starts').fill(MONDAY);
    await page.getByRole('button', { name: 'Once', exact: true }).click();
  });

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).not.toHaveURL(/\/events\//);
  const { data } = await service.from('events').select('starts_at, duration_minutes').eq('user_id', DEV_USER_ID).eq('title', TITLE).single().throwOnError();
  expect([Date.parse(data.starts_at), data.duration_minutes]).toEqual([Date.parse(at(MONDAY, '13:00')), 60]);
});

test('event form: an edited event never overlaps itself, but does overlap types hidden on the calendar', async ({ page }) => {
  const id = await addEvent({ starts_at: at(MONDAY, '17:00'), duration_minutes: 60, repeat: 'weekly', weekdays: [1] });
  await showTypes(['class', 'event']);
  await signIn(page);
  await page.goto(`/events/${id}`);
  await expect(blocks(page)).toHaveText(['MATH 2331', 'CS 3500']);
  await expect(line(page)).toHaveText(/^First on Mon, /);
  await field(page, 'Start').fill('13:00');
  await expect(line(page)).toHaveText(/overlaps CS 3500, 11:45am–1:25pm$/);
});

test('event form: a weekly event under way shows its next meeting, with every hour label whole', async ({ page }) => {
  const id = await addEvent({ starts_at: at(addDays(MONDAY, -70), '21:30'), duration_minutes: 80, repeat: 'weekly', weekdays: [1] });
  await signIn(page);
  await page.goto(`/events/${id}`);
  await expect(line(page)).toHaveText(`Next on ${new Date(`${MONDAY}T12:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`);
  await expect(blocks(page)).toHaveText(['MATH 2331', 'CS 3500']);
  await atRest(page);
  const label = (await page.locator('.day-ruler-hours span', { hasText: '10pm' }).boundingBox())!;
  const clip = (await page.locator('.day-ruler-body').boundingBox())!;
  expect(label.x + label.width).toBeLessThanOrEqual(clip.x + clip.width);
  await proofShot(page, 'event-day-next');
});

test('event form: a day that can’t be loaded shows nothing, and the event still saves', async ({ page }) => {
  await signIn(page);
  await page.route('**/rest/v1/coursework*', (route) => route.fulfill({ status: 500, json: { message: 'down' } }));
  const failed = page.waitForResponse((r) => r.url().includes('/rest/v1/coursework') && r.status() === 500);
  await page.goto(`/events/new?date=${MONDAY}&start=12:00&end=13:00`);
  await failed;
  await field(page, 'Title').fill(TITLE);
  await page.waitForLoadState('networkidle');
  await expect(closed(page)).toHaveCount(1);
  await expect(page.getByText('down')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).not.toHaveURL(/\/events\//);
  const { count } = await service.from('events').select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID).eq('title', TITLE);
  expect(count).toBe(1);
});
