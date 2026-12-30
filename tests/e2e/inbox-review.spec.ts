import { expect, test } from '@playwright/test';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { CS_ID, DEV_USER_ID, MATH_ID, phone, proofShot, service, signIn, startClean } from './helpers';
import { animationsDone, controlTime, letTimePass } from './quiet';

test.beforeEach(startClean);

test('review list: reject, undo, reject all', async ({ page }) => {
  await controlTime(page);
  page.on('dialog', (d) => d.accept());
  // A fresh Canvas state, so Sync now finds the 8 built-in sample items.
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID);
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).not('canvas_assignment_id', 'is', null);
  await service.from('canvas_courses').delete().eq('user_id', DEV_USER_ID);
  await signIn(page);

  await page.getByRole('link', { name: 'Settings' }).first().click();
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Synced' })).toContainText('8 new');
  // New Inbox items get a notification that leaves on its own when its View button's countdown (6 seconds) runs out.
  const notice = page.locator('.toast').filter({ hasText: 'in your Inbox' });
  await expect(notice).toContainText('8 new items in your Inbox');
  await expect(notice.getByRole('button', { name: 'View' })).toBeVisible();
  await page.mouse.move(0, 0);
  await page.clock.runFor(6_000);
  await expect(notice).toHaveCount(0);

  await page.getByRole('link', { name: /^Inbox/ }).first().click();
  const cards = page.locator('.review-item');
  await expect(cards).toHaveCount(8);

  // No class headers: each card carries its class.
  await expect(page.locator('.section-title')).toHaveCount(0);
  await expect(cards.first().locator('.class-tag')).toBeVisible();

  if (phone(page)) {
    await test.step('a swipe the system interrupts puts the card back undecided', async () => {
      const touch = (steps: [string, number][]) => cards.first().locator('.review-card').evaluate((el, steps) => {
        const r = el.getBoundingClientRect();
        for (const [type, share] of steps) {
          const at = [new Touch({ identifier: 1, target: el, clientX: r.left + r.width * share, clientY: r.top + 20 })];
          el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchcancel' ? [] : at, changedTouches: at }));
        }
      }, steps);
      await touch([['touchstart', 0.05], ['touchmove', 0.1], ['touchmove', 0.95]]);
      await expect(cards.first()).toHaveClass(/armed/);
      await touch([['touchcancel', 0.95]]);
      await animationsDone(page);
      await letTimePass(page, 800);
      await expect(cards).toHaveCount(8);
      await expect(cards.first()).not.toHaveClass(/swiping/);
      await expect(page.locator('.toast')).toHaveCount(0);
    });
  }

  await cards.first().getByRole('button', { name: 'Reject', exact: true }).click();
  await expect(cards).toHaveCount(7);
  await expect(page.locator('.toast .toast-action')).not.toHaveClass(/item-color/); // a reject stays yellow
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(cards).toHaveCount(8);

  // Approving one: its Undo takes the class's color.
  await cards.first().getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(cards).toHaveCount(7);
  await expect(page.locator('.toast').filter({ hasText: 'Approved' }).locator('.toast-action')).toHaveClass(/item-color/);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(cards).toHaveCount(8);

  await page.getByRole('button', { name: 'Reject all' }).click();
  await expect(page.getByText('All caught up')).toBeVisible();
  await expect(page.getByText('New and changed')).toHaveCount(0);
  // Rejected Canvas items stay rejected, so checking again finds nothing new.
  await page.getByRole('button', { name: /Check Canvas now/ }).click();
  await expect(page.getByRole('button', { name: 'Nothing new' })).toBeVisible();
  await test.step('the check comes back as a plain sticker, with nothing drawn around it', async () => {
    const check = page.locator('.inbox-check');
    await expect(check).toBeVisible();
    const outside = await check.locator('path, circle, line').evaluateAll((shapes) =>
      (shapes as SVGGraphicsElement[]).filter((shape) => {
        const { x, y, width, height } = shape.getBBox();
        return Math.min(x, y) < 0 || Math.max(x + width, y + height) > 64;
      }).map((shape) => shape.outerHTML));
    expect(outside).toEqual([]);
  });
  await proofShot(page, 'inbox-nothing-new');
  await page.clock.runFor(2_000);
  await expect(page.getByRole('button', { name: /Check Canvas now/ })).toBeVisible();
});

test('a past-due syllabus item waits in the Inbox set to go in done; flipped off, it goes in not done', async ({ page }) => {
  const keys = ['syllabus:e2e-past-due-a', 'syllabus:e2e-past-due-b'];
  const due = zonedToUtc(addDays(todayIn('America/New_York'), -2), '23:59', 'America/New_York').toISOString();
  const titles = ['E2E Old Lab A', 'E2E Old Lab B'];
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID).in('external_key', keys);
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).in('title', titles);
  await service.from('review_items').insert(keys.map((key, i) => ({
    user_id: DEV_USER_ID, source: 'syllabus', kind: 'coursework_new', class_id: MATH_ID, external_key: key, fingerprint: key,
    payload: { title: titles[i], kind: 'assignment', class_id: MATH_ID, due_at: due },
  })));
  try {
    await signIn(page);
    await page.getByRole('link', { name: /^Inbox/ }).first().click();
    const [a, b] = titles.map((t) => page.locator('.review-item', { hasText: t }));
    await expect(a.getByRole('button', { name: 'Past due' })).toHaveAttribute('aria-pressed', 'true');
    await b.getByRole('button', { name: 'Past due' }).click();
    await expect(b.getByRole('button', { name: 'Past due' })).toHaveAttribute('aria-pressed', 'false');
    for (const card of [a, b]) {
      await card.getByRole('button', { name: 'Approve', exact: true }).click();
      await expect(card).toHaveCount(0);
    }
    await expect.poll(async () => {
      const { data } = await service.from('coursework').select('title, is_completed').eq('user_id', DEV_USER_ID).in('title', titles).order('title');
      return data;
    }).toEqual([{ title: titles[0], is_completed: true }, { title: titles[1], is_completed: false }]);
  } finally {
    await service.from('review_items').delete().eq('user_id', DEV_USER_ID).in('external_key', keys);
    await service.from('coursework').delete().eq('user_id', DEV_USER_ID).in('title', titles);
  }
});

test('Inbox shows a Canvas quiz on a class day at the class’s time', async ({ page }) => {
  // CS 3500 meets Mondays 11:45am–1:25pm; Canvas says the quiz is due 11:59pm.
  let mon = addDays(todayIn('America/New_York'), 2);
  while (weekdayOf(mon) !== 1) mon = addDays(mon, 1);
  const key = 'canvas:e2e-class-day-quiz';
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID).eq('external_key', key);
  await service.from('review_items').insert({
    user_id: DEV_USER_ID, source: 'canvas', kind: 'coursework_new', class_id: CS_ID, external_key: key, fingerprint: key,
    payload: { title: 'E2E Quiz 9', kind: 'quiz', class_id: CS_ID, due_at: zonedToUtc(mon, '23:59', 'America/New_York').toISOString() },
  });
  try {
    await signIn(page);
    await page.getByRole('link', { name: /^Inbox/ }).first().click();
    const card = page.locator('.review-item', { hasText: 'E2E Quiz 9' });
    await expect(card.locator('.review-meta')).toContainText('Quiz · in place of class');
    await expect(card.locator('.review-when')).toContainText(/Mon, \w+ \d+, 11:45\s?am/);
    await expect(card).not.toContainText('11:59');
  } finally {
    await service.from('review_items').delete().eq('user_id', DEV_USER_ID).eq('external_key', key);
  }
});

test('Inbox: a whole semester of Canvas work is rejected and brought back at once', async ({ page }) => {
  const COUNT = 230;
  page.on('dialog', (d) => d.accept());
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID).throwOnError();
  await service.from('review_items').insert(Array.from({ length: COUNT }, (_, i) => ({
    user_id: DEV_USER_ID, source: 'canvas', kind: 'coursework_new', class_id: CS_ID, external_key: `e2e-semester:${i}`, fingerprint: `e2e-semester:${i}`,
    payload: { title: `Reading ${i + 1}`, kind: 'assignment', class_id: CS_ID, due_at: zonedToUtc(addDays(todayIn('America/New_York'), 7 + (i % 90)), '23:59', 'America/New_York').toISOString() },
  }))).throwOnError();
  const stored = async (status: string) => (await service.from('review_items').select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID).eq('status', status).throwOnError()).count;
  try {
    await signIn(page);
    await page.goto('/review');
    await expect(page.locator('.review-item')).toHaveCount(COUNT);
    await page.getByRole('button', { name: 'Reject all' }).click();
    await expect(page.locator('.toast')).toContainText(`${COUNT} rejected`);
    await expect(page.locator('.review-item')).toHaveCount(0);
    expect(await stored('rejected')).toBe(COUNT);
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.review-item')).toHaveCount(COUNT);
    expect(await stored('pending')).toBe(COUNT);
    await proofShot(page, 'inbox-semester-back');
  } finally {
    await service.from('review_items').delete().eq('user_id', DEV_USER_ID).throwOnError();
  }
});
