// Renders design/mark.svg and design/mark-small.svg into the favicons, Apple touch icon and PWA icons in public/.
// Run with `npm run icons` (uses Playwright's Chromium; install it once with `npm run e2e:install`).
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';
import { chromium } from '@playwright/test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const write = (name, data) => writeFileSync(new URL(`public/${name}`, root), data);
const mark = read('design/mark.svg');
const small = read('design/mark-small.svg'); // thicker outline, no eraser: for 32px and below
const cream = '#FCF8EC';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 600, height: 600 } });

// The mark at `scale` of a size×size canvas; transparent unless a background is given (iOS shows transparency as black).
async function png(svg, size, scale = 1, background) {
  const s = Math.round(size * scale);
  await page.setContent(
    `<body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${background ?? 'transparent'}">` +
      `<img width="${s}" height="${s}" src="data:image/svg+xml;base64,${svg.toString('base64')}"></body>`,
  );
  return page.screenshot({ clip: { x: 0, y: 0, width: size, height: size }, omitBackground: !background });
}

// ICO = 6-byte header + one 16-byte directory entry per image, followed by the PNGs as-is.
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); // type 1 = icon
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size % 256, e); // width; 0 means 256
    head.writeUInt8(size % 256, e + 1); // height
    head.writeUInt16LE(1, e + 4); // colour planes
    head.writeUInt16LE(32, e + 6); // bits per pixel
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.data)]);
}

const favicon = ico([
  { size: 16, data: await png(small, 16) },
  { size: 32, data: await png(small, 32) },
  { size: 48, data: await png(mark, 48) },
]);
// Every directory entry must point at a PNG signature.
for (let i = 0; i < favicon.readUInt16LE(4); i++) assert.equal(favicon.readUInt32BE(favicon.readUInt32LE(6 + 16 * i + 12)), 0x89504e47);
write('favicon.ico', favicon);
copyFileSync(new URL('design/mark-small.svg', root), new URL('public/favicon.svg', root));
write('apple-touch-icon.png', await png(mark, 180, 0.7, cream));
write('pwa-192.png', await png(mark, 192, 0.75, cream));
write('pwa-512.png', await png(mark, 512, 0.75, cream));
write('pwa-maskable-512.png', await png(mark, 512, 0.6, cream)); // inside the maskable safe-zone circle
await browser.close();
