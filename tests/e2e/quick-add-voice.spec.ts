import { expect, test, type Page } from '@playwright/test';
import { DEV_USER_ID, openAddSheet, proofShot, service, signIn } from './helpers';

const TITLE = 'E2E voice';

test.use({ serviceWorkers: 'block' });

type Mic = { onresult: (e: object) => void; onend: () => void };
declare global {
  interface Window {
    mic?: Mic;
  }
}

const mainToast = (page: Page) => page.locator('.toast').filter({ hasNotText: 'Inbox' });
const field = (page: Page) => page.getByLabel('Quick add');
const tapMic = (page: Page, name: 'Speak' | 'Done speaking') => page.getByRole('button', { name }).filter({ visible: true }).click();
const hear = (page: Page, transcript: string, isFinal: boolean) =>
  page.evaluate(([transcript, isFinal]) => window.mic!.onresult({ results: [{ isFinal, 0: { transcript } }] }), [transcript, isFinal] as const);

function countAdds(page: Page) {
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/quick-add')) sent.push(r.postDataJSON().text);
  });
  return sent;
}

const cleanUp = () => service.from('events').delete().eq('user_id', DEV_USER_ID).ilike('title', `${TITLE}%`).throwOnError();

test.beforeEach(async ({ page }) => {
  await cleanUp();
  await page.addInitScript(() => {
    class FakeMic {
      onresult = () => {};
      onend = () => {};
      start() {
        window.mic = this;
      }
      stop() {
        this.onend();
      }
      abort() {
        setTimeout(() => this.onend());
      }
    }
    Object.assign(window, { SpeechRecognition: FakeMic });
  });
  await signIn(page);
  await openAddSheet(page);
});
test.afterEach(cleanUp);

test('voice: tapping the mic and saying nothing keeps the typed sentence', async ({ page }) => {
  const sent = countAdds(page);
  await field(page).fill(`${TITLE} dinner Fri at`);
  await tapMic(page, 'Speak');
  await expect(field(page)).toHaveValue(`${TITLE} dinner Fri at`);
  await proofShot(page, 'mic-listening-keeps-text');
  await tapMic(page, 'Done speaking');
  await expect(page.getByRole('button', { name: 'Speak' }).filter({ visible: true })).toBeVisible();
  await expect(field(page)).toHaveValue(`${TITLE} dinner Fri at`);
  await proofShot(page, 'mic-stopped-keeps-text');
  expect(sent).toEqual([]);
});

test('voice: spoken words go after the typed ones and both are added', async ({ page }) => {
  const sent = countAdds(page);
  await field(page).fill(`${TITLE} dinner`);
  await tapMic(page, 'Speak');
  await hear(page, 'tomorrow', false);
  await expect(field(page)).toHaveValue(`${TITLE} dinner tomorrow`);
  await proofShot(page, 'mic-adds-to-text');
  await hear(page, 'tomorrow 7pm', true);
  await expect(mainToast(page)).toContainText(`Added ${TITLE} dinner`);
  expect(sent).toEqual([`${TITLE} dinner tomorrow 7pm`]);
});

test('voice: Enter while listening adds what shows, once', async ({ page }) => {
  const sent = countAdds(page);
  await field(page).fill(`${TITLE} lunch tomorrow noon`);
  await tapMic(page, 'Speak');
  await field(page).press('Enter');
  await hear(page, 'never mind', true);
  await expect(mainToast(page)).toContainText(`Added ${TITLE} lunch`);
  expect(sent).toEqual([`${TITLE} lunch tomorrow noon`]);
  await openAddSheet(page);
  await expect(field(page)).toHaveValue('');
});

test('voice: saying a failed sentence again replaces it', async ({ page }) => {
  await page.route('**/api/quick-add', (route) => route.fulfill({ status: 400, json: { error: 'No idea what that is' } }), { times: 1 });
  await field(page).fill(`${TITLE} blah`);
  await field(page).press('Enter');
  await expect(page.getByRole('alert')).toContainText('No idea what that is');
  await tapMic(page, 'Speak');
  await expect(field(page)).toHaveValue(`${TITLE} blah`);
  await hear(page, `${TITLE} brunch tomorrow 11am`, false);
  await expect(field(page)).toHaveValue(`${TITLE} brunch tomorrow 11am`);
});

test('voice: a sentence set aside and brought back keeps its words when the mic is tapped', async ({ page }) => {
  let answer = () => {};
  const answered = new Promise<void>((r) => (answer = r));
  await page.route('**/api/quick-add', async (route) => {
    await answered;
    await route.fulfill({ status: 400, json: { error: 'No idea what that is' } });
  }, { times: 1 });
  await field(page).fill(`${TITLE} blah`);
  await field(page).press('Enter');
  await expect(field(page)).toHaveCount(0);
  await openAddSheet(page);
  await field(page).fill(`${TITLE} dinner Fri at`);
  answer();
  const bringBack = page.getByRole('button', { name: 'Bring it back' });
  await bringBack.click();
  await expect(field(page)).toHaveValue(`${TITLE} blah`);
  await bringBack.click();
  await expect(field(page)).toHaveValue(`${TITLE} dinner Fri at`);
  await tapMic(page, 'Speak');
  await hear(page, '7pm', false);
  await expect(field(page)).toHaveValue(`${TITLE} dinner Fri at 7pm`);
});

const listeningMic = (page: Page) => page.getByRole('button', { name: 'Done speaking' }).filter({ visible: true });
const soundArcs = (page: Page) => listeningMic(page).locator('.mic-arcs');
const fill = (page: Page) => listeningMic(page).locator('.mic-fill');
const fillTop = (page: Page) => fill(page).evaluate((el) => (el instanceof SVGGraphicsElement ? el.getBBox().y : NaN));
const quietFillTop = (page: Page) => expect.poll(() => fillTop(page)).toBeLessThan(14);

const hearFarAhead = (page: Page, transcript: string) => page.evaluate((transcript) => {
  const now = performance.now.bind(performance);
  performance.now = () => now() + 60_000;
  window.mic!.onresult({ results: [{ isFinal: false, 0: { transcript } }] });
  performance.now = now;
}, transcript);

for (const theme of ['light', 'dark']) {
  test(`voice (${theme}): the mic fills and draws sound while words arrive, and settles in a pause`, async ({ page }) => {
    await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme);
    await proofShot(page, `mic-${theme}-1-idle`);
    await tapMic(page, 'Speak');
    await expect(fill(page)).toHaveAttribute('d', /^M/);
    await quietFillTop(page);
    const quiet = await fillTop(page);
    await expect(soundArcs(page)).toHaveAttribute('d', '');
    await proofShot(page, `mic-${theme}-2-quiet`);

    await hearFarAhead(page, 'Study session with Maya');
    await expect(soundArcs(page)).toHaveAttribute('d', /^M/);
    await expect.poll(() => fillTop(page)).toBeLessThan(quiet - 6);
    await proofShot(page, `mic-${theme}-3-words`);

    await hear(page, 'Study session with Maya Thursday', false);
    await expect(soundArcs(page)).toHaveAttribute('d', '');
  });
}

test('voice: the mic is the plain icon again when it stops', async ({ page }) => {
  await tapMic(page, 'Speak');
  await expect(fill(page)).toHaveCount(1);
  await tapMic(page, 'Done speaking');
  const mic = page.getByRole('button', { name: 'Speak' }).filter({ visible: true });
  await expect(mic.locator('.mic')).toBeVisible();
  await expect(mic.locator('.mic-fill, .mic-arcs')).toHaveCount(0);
});

test('voice: listening again starts quiet, whatever was heard before', async ({ page }) => {
  await tapMic(page, 'Speak');
  await hearFarAhead(page, 'Study session');
  await expect(soundArcs(page)).toHaveAttribute('d', /^M/);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(field(page)).toHaveCount(0);
  await openAddSheet(page);
  await tapMic(page, 'Speak');
  const drawn = await soundArcs(page).evaluate(async (arcs) => {
    const seen: string[] = [];
    for (let i = 0; i < 30; i++) {
      await new Promise(requestAnimationFrame);
      seen.push(arcs.getAttribute('d') ?? '');
    }
    return seen.filter(Boolean);
  });
  expect(drawn).toEqual([]);
});

test('voice: with reduced motion the mic holds still while it listens', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await tapMic(page, 'Speak');
  await expect(fill(page)).toHaveAttribute('d', /^M/);
  const before = await fill(page).getAttribute('d');
  await hearFarAhead(page, 'Study session');
  await expect(field(page)).toHaveValue('Study session');
  await expect(fill(page)).toHaveAttribute('d', before!);
  await proofShot(page, 'mic-reduced-motion');
});
