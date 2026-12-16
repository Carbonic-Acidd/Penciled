// Renders the calendar in each scheme: node design/color-schemes/render.mjs (needs `npm run dev` and local Supabase).
// Run with PLAYWRIGHT_BROWSERS_PATH=0. Writes <scheme>-laptop.png and <scheme>-phone.png next to this file.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const schemes = fs.readdirSync(dir).filter((f) => /^\d-.*\.css$/.test(f));
const browser = await chromium.launch();
for (const [name, viewport] of [['laptop', { width: 1280, height: 820 }], ['phone', { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: name === 'phone' ? 2 : 1, colorScheme: 'light' });
  await page.goto('http://localhost:5173/');
  await page.getByLabel('Email').fill('dev@penciled.local');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('.month').waitFor();
  await page.waitForTimeout(800);
  for (const file of schemes) {
    const style = await page.addStyleTag({ content: fs.readFileSync(path.join(dir, file), 'utf8') });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(dir, `${file.replace('.css', '')}-${name}.png`) });
    await style.evaluate((s) => s.remove());
  }
  await page.close();
}
await browser.close();
