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
  await expect(page.locator('.toast')).toContainText(`Added ${TITLE} dinner`);
  expect(sent).toEqual([`${TITLE} dinner tomorrow 7pm`]);
});

test('voice: Enter while listening adds what shows, once', async ({ page }) => {
  const sent = countAdds(page);
  await field(page).fill(`${TITLE} lunch tomorrow noon`);
  await tapMic(page, 'Speak');
  await field(page).press('Enter');
  await hear(page, 'never mind', true);
  await expect(page.locator('.toast')).toContainText(`Added ${TITLE} lunch`);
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
