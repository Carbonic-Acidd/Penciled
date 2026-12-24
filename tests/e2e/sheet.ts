import type { Page } from '@playwright/test';

export async function pullSheet(page: Page, { by, slow = false }: { by?: number; slow?: boolean } = {}) {
  await page.locator('.modal').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const head = (await page.locator('.modal-head').boundingBox())!;
  const x = head.x + head.width * 0.3;
  const y = head.y + 8;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, by === undefined ? page.viewportSize()!.height - 10 : y + by, { steps: 6 });
  if (slow) await page.waitForTimeout(200);
  await page.mouse.up();
}
