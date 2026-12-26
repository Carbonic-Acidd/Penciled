import type { Page, Request } from '@playwright/test';

const unanswered = new WeakMap<Page, Set<Request>>();

export function followRequests(page: Page) {
  const sent = new Set<Request>();
  unanswered.set(page, sent);
  page.on('request', (request) => sent.add(request));
  page.on('requestfinished', (request) => sent.delete(request));
  page.on('requestfailed', (request) => sent.delete(request));
}

export async function controlTime(page: Page) {
  followRequests(page);
  await page.clock.install();
}

const nextAnswer = (page: Page) => new Promise<unknown>((done) => {
  page.once('requestfinished', done);
  page.once('requestfailed', done);
});

export const twoFrames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

export async function requestsHandled(page: Page, held?: Request) {
  const sent = unanswered.get(page);
  if (!sent) throw new Error('Call followRequests or controlTime before the page opens');
  const isWaiting = () => [...sent].some((request) => request !== held);
  do {
    while (isWaiting()) await nextAnswer(page);
    await twoFrames(page);
  } while (isWaiting());
}

export async function letTimePass(page: Page, ms: number) {
  await requestsHandled(page);
  for (let left = ms; left > 0; left -= 100) {
    await page.clock.runFor(Math.min(left, 100));
    await requestsHandled(page);
  }
}

export async function outboxSent(page: Page) {
  await twoFrames(page);
  await page.evaluate(() => navigator.locks.request('penciled-outbox', () => {}));
  await twoFrames(page);
}

export async function animationsDone(page: Page) {
  await twoFrames(page);
  await page.evaluate(async () => {
    const running = () => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity);
    while (running().length) await Promise.all(running().map((a) => a.finished.catch(() => {})));
  });
}
