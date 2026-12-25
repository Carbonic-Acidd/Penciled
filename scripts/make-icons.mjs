// Cuts the pencil-p and its squiggle out of design/Polished Penciled Logo on Cream.png and writes the in-app logo
// (src/components/logo.webp, logo-dark.webp) and the favicon, Apple touch icon and PWA icons in public/.
// Run with `npm run icons` (uses Playwright's Chromium; install it once with `npm run e2e:install`).
/* global console, document, Image, ImageData -- the page.evaluate part runs in Chromium */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';
import { chromium } from '@playwright/test';

const root = new URL('../', import.meta.url);
const write = (path, data) => writeFileSync(new URL(path, root), data);
const logo = readFileSync(new URL('design/Polished Penciled Logo on Cream.png', root)).toString('base64');
const cream = '#FCF8EC';

const browser = await chromium.launch();
const page = await browser.newPage();
const out = await page.evaluate(
  async ({ logo, cream }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${logo}`;
    await img.decode();
    const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

    // The mark (pencil + squiggle) sits left of the wordmark, which starts at x≈1500 in the 4400×1440 original.
    const src = canvas(img.width, img.height).getContext('2d', { willReadFrequently: true });
    src.drawImage(img, 0, 0);
    const all = src.getImageData(0, 0, img.width, img.height).data;
    const bg = [all[0], all[1], all[2]];
    const off = (x, y) => (y * img.width + x) * 4;
    const diff = (d, i) => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
    let x0 = Infinity, y0 = Infinity, x1 = 0, y1 = 0;
    for (let y = 0; y < img.height; y++)
      for (let x = 0; x < 1460; x++)
        if (diff(all, off(x, y)) > 40) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const pad = 8;
    const w = x1 - x0 + 1 + 2 * pad, h = y1 - y0 + 1 + 2 * pad;
    const cut = src.getImageData(x0 - pad, y0 - pad, w, h);
    const d = cut.data;
    const n = w * h;

    // Paper = background-coloured pixels reachable from the edge or from inside the p's loop (its hole is enclosed).
    const paper = new Uint8Array(n);
    const near = (p) => diff(d, p * 4) < 30;
    const stack = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    // The paper pixel nearest the loop's middle seeds the hole.
    let hole = -1, best = Infinity;
    const hx = Math.round(w * 0.6), hy = Math.round(h * 0.3);
    for (let y = hy - 80; y < hy + 80; y++)
      for (let x = hx - 120; x < hx + 120; x++) {
        const p = y * w + x, dist = (x - hx) ** 2 + (y - hy) ** 2;
        if (near(p) && dist < best) { best = dist; hole = p; }
      }
    if (hole >= 0) stack.push(hole);
    while (stack.length) {
      const p = stack.pop();
      if (paper[p] || !near(p)) continue;
      paper[p] = 1;
      const x = p % w;
      if (x > 0) stack.push(p - 1);
      if (x < w - 1) stack.push(p + 1);
      if (p >= w) stack.push(p - w);
      if (p < n - w) stack.push(p + w);
    }

    // Distance (in steps, up to 6) from paper, so the soft edge can borrow its colour from solid ink just inside it.
    const dist = new Uint8Array(n).fill(255);
    let ring = [];
    for (let p = 0; p < n; p++) if (paper[p]) { dist[p] = 0; ring.push(p); }
    for (let k = 1; k <= 6; k++) {
      const next = [];
      for (const p of ring) {
        const x = p % w;
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
          if (q >= 0 && q < n && dist[q] === 255) { dist[q] = k; next.push(q); }
      }
      ring = next;
    }
    const edge = 3;
    const solid = new Uint8ClampedArray(d); // colours before the edge is touched
    for (let p = 0; p < n; p++) {
      const i = p * 4;
      if (paper[p]) { d[i + 3] = 0; continue; }
      if (dist[p] > edge) continue;
      // Nearest solid ink pixel (beyond the edge band) is the colour this pixel is a mix of, with the paper.
      const x = p % w, y = (p - x) / w;
      let fg = -1, fd = Infinity;
      for (let dy = -8; dy <= 8; dy++)
        for (let dx = -8; dx <= 8; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (dist[q] > edge) {
            const dd = dx * dx + dy * dy;
            if (dd < fd) { fd = dd; fg = q; }
          }
        }
      if (fg < 0) continue;
      const f = [solid[fg * 4], solid[fg * 4 + 1], solid[fg * 4 + 2]];
      const span = (f[0] - bg[0]) ** 2 + (f[1] - bg[1]) ** 2 + (f[2] - bg[2]) ** 2;
      if (span < 900) continue;
      const a = Math.min(1, Math.max(0, ((d[i] - bg[0]) * (f[0] - bg[0]) + (d[i + 1] - bg[1]) * (f[1] - bg[1]) + (d[i + 2] - bg[2]) * (f[2] - bg[2])) / span));
      d[i] = f[0]; d[i + 1] = f[1]; d[i + 2] = f[2]; d[i + 3] = Math.round(a * 255);
    }
    const light = canvas(w, h);
    light.getContext('2d').putImageData(cut, 0, 0);

    // Dark paper: the charcoal outline and lead go near-black so they still frame the pencil (charcoal melts into it).
    const darkData = new ImageData(new Uint8ClampedArray(d), w, h);
    const dd = darkData.data;
    const black = [21, 21, 20];
    for (let i = 0; i < dd.length; i += 4) {
      const hi = Math.max(dd[i], dd[i + 1], dd[i + 2]), lo = Math.min(dd[i], dd[i + 1], dd[i + 2]);
      if (hi - lo > 30) continue; // coloured: pencil, eraser
      const t = Math.min(1, Math.max(0, (125 - hi) / 50)); // 1 for the charcoal, 0 from the squiggle's gray up
      for (let k = 0; k < 3; k++) dd[i + k] = dd[i + k] * (1 - t) + black[k] * t;
    }
    const dark = canvas(w, h);
    dark.getContext('2d').putImageData(darkData, 0, 0);

    // Halve repeatedly, then one last smooth step: a single big downscale goes grainy.
    function scaled(source, sw, sh, background, size = 0) {
      let cur = source;
      while (cur.width / 2 > sw) {
        const half = canvas(Math.round(cur.width / 2), Math.round(cur.height / 2));
        const g = half.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(cur, 0, 0, half.width, half.height);
        cur = half;
      }
      const W = size || sw, H = size || sh;
      const c = canvas(W, H);
      const g = c.getContext('2d');
      if (background) { g.fillStyle = background; g.fillRect(0, 0, W, H); }
      g.imageSmoothingQuality = 'high';
      g.drawImage(cur, Math.round((W - sw) / 2), Math.round((H - sh) / 2), sw, sh);
      return c;
    }
    const base64 = (c, type, quality) => c.toDataURL(type, quality).split(',')[1];

    function fewerColors(c) {
      const alphaStep = 15, tolerance = 7;
      const g = c.getContext('2d');
      const image = g.getImageData(0, 0, c.width, c.height);
      const { data } = image;
      const colors = new Map();
      const pixels = [];
      for (let i = 0; i < data.length; i += 4) {
        const a = Math.round(data[i + 3] / alphaStep) * alphaStep;
        const rgba = [...data.subarray(i, i + 3)].map((v) => Math.round(v * a / 255)).concat(a);
        const key = rgba.join();
        const color = colors.get(key) ?? { rgba, count: 0 };
        color.count++;
        colors.set(key, color);
        pixels.push(color);
      }
      const palette = [];
      for (const { rgba } of [...colors.values()].sort((a, b) => b.count - a.count))
        if (!palette.some((kept) => kept.every((v, k) => Math.abs(v - rgba[k]) <= tolerance))) palette.push(rgba);
      const distance = (a, b) => a.reduce((sum, v, k) => sum + (v - b[k]) ** 2, 0);
      for (const color of colors.values())
        color.kept = palette.reduce((best, kept) => (distance(kept, color.rgba) < distance(best, color.rgba) ? kept : best));
      pixels.forEach(({ kept: [r, green, b, a] }, p) => data.set(a ? [r, green, b].map((v) => v * 255 / a).concat(a) : [0, 0, 0, 0], p * 4));
      g.putImageData(image, 0, 0);
      return { palette: palette.length, webp: base64(c, 'image/webp', 1) };
    }
    // The mark at `scale` of a size×size square; iOS shows transparency as black, so Home Screen icons get paper.
    const icon = (size, scale, background) => {
      const fit = Math.min(size * scale / w, size * scale / h);
      return base64(scaled(light, Math.round(w * fit), Math.round(h * fit), background, size), 'image/png');
    };
    const loginHeight = 80, densest = 3;
    const inApp = loginHeight * densest;
    const appW = Math.round(loginHeight * w / h) * densest;
    const lightLogo = fewerColors(scaled(light, appW, inApp));
    const darkLogo = fewerColors(scaled(dark, appW, inApp));
    return {
      ratio: w / h,
      logoColors: Math.max(lightLogo.palette, darkLogo.palette),
      'src/components/logo.webp': lightLogo.webp,
      'src/components/logo-dark.webp': darkLogo.webp,
      favicon16: icon(16, 1),
      favicon32: icon(32, 1),
      favicon48: icon(48, 1),
      'public/apple-touch-icon.png': icon(180, 0.74, cream),
      'public/pwa-192.png': icon(192, 0.78, cream),
      'public/pwa-512.png': icon(512, 0.78, cream),
      'public/pwa-maskable-512.png': icon(512, 0.62, cream), // inside the maskable safe-zone circle
    };
  },
  { logo, cream },
);
await browser.close();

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

assert.ok(out.logoColors <= 256, `${out.logoColors} logo colours: WebP only packs 256 or fewer into a palette`);
const bytes = (b64) => Buffer.from(b64, 'base64');
const favicon = ico([16, 32, 48].map((size) => ({ size, data: bytes(out[`favicon${size}`]) })));
// Every directory entry must point at a PNG signature.
for (let i = 0; i < favicon.readUInt16LE(4); i++) assert.equal(favicon.readUInt32BE(favicon.readUInt32LE(6 + 16 * i + 12)), 0x89504e47);
write('public/favicon.ico', favicon);
for (const [path, data] of Object.entries(out)) if (path.includes('/')) write(path, bytes(data));
console.log(`logo width/height: ${out.ratio.toFixed(4)} (LOGO_RATIO in src/components/logo-mark.tsx)`);
