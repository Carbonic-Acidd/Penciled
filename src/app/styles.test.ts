import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TAB_COLORS } from '../features/scratch-pad/pad-tabs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const index = read('./styles.css');
const files = [...index.matchAll(/^@import '(\.[^']+\.css)';$/gm)].map(([, path]) => path);
const css = files.map(read).join('\n');
const num = (re: RegExp) => Number(css.match(re)?.[1]);
const dashes = (selector: string) => css.match(new RegExp(`${selector} \\{[^}]*stroke-dasharray: ([\\d.]+) ([\\d.]+)`))!.slice(1).map(Number);

// WebKit (iPhone) draws a round cap for a zero-length dash, so a hidden stroke whose offset sat on a dash's edge left a dot.
// A hidden path covers pattern positions offset..offset + length: all of it must be strictly inside the gap.
function expectHidden([dash, gap]: number[], offset: number, length: number) {
  expect(Math.abs(offset)).toBeGreaterThan(dash);
  expect(Math.abs(offset) + length).toBeLessThan(dash + gap);
}

const MAX_BYTES = 12_000;

describe('styles stay split by feature', () => {
  it('styles.css holds only the imports, whose order is the cascade', () => {
    expect(index).toBe(files.map((path) => `@import '${path}';\n`).join(''));
  });
  const src = new URL('../', import.meta.url);
  const inSrc = (type: RegExp) => readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((path) => type.test(path)).map((path) => new URL(path.replaceAll('\\', '/'), src).href);
  it('every stylesheet in src is imported exactly once', () => {
    const onDisk = inSrc(/\.css$/);
    const imported = [new URL('./styles.css', import.meta.url), ...files.map((path) => new URL(path, import.meta.url))].map((url) => url.href);
    expect(imported.sort()).toEqual(onDisk.sort());
    expect(css).not.toMatch(/@import\b/);
  });
  it('styles.css is the only stylesheet the code imports, and only main.tsx imports it', () => {
    const imports = inSrc(/\.tsx?$/).flatMap((url) =>
      [...readFileSync(new URL(url), 'utf8').matchAll(/\b(?:import|from|glob)\b[\s([]*['"`]([^'"`]*\.css\b[^'"`]*)['"`]/g)].map(([, path]) => [url.slice(src.href.length), path]),
    );
    expect(imports).toEqual([['app/main.tsx', './styles.css']]);
  });
  it.each(files)(`%s is at most ${MAX_BYTES} bytes, small enough to read whole`, (path) => {
    expect(Buffer.byteLength(read(path))).toBeLessThanOrEqual(MAX_BYTES);
  });
});

describe('hidden pencil strokes leave no dot on iOS', () => {
  it('inbox check mark', () => {
    const d = dashes('\\.inbox-check \\.mark');
    expectHidden(d, num(/@keyframes inbox-tick \{ from \{ stroke-dashoffset: ([\d.]+)/), 40); // the mark's pathLength
    expectHidden(d, num(/@keyframes inbox-untick \{ to \{ stroke-dashoffset: ([\d.]+)/), 40);
  });
  it('Inbox done chip, when not done', () => {
    expectHidden(dashes('\\.done-chip path'), num(/\.done-chip\[aria-pressed='false'\] path \{ stroke-dashoffset: ([\d.]+)/), 20); // its pathLength
  });
  // Inside the gap was not enough on an iPhone: a dot stayed in the middle of the checking ring. Hidden also means transparent.
  it('hidden check marks are transparent too', () => {
    expect(css).toMatch(/@keyframes inbox-tick \{ from \{ stroke-dashoffset: [\d.]+; opacity: 0; \}/);
    expect(css).toMatch(/@keyframes inbox-untick \{ to \{ stroke-dashoffset: [\d.]+; opacity: 0; \}/);
    expect(css).toMatch(/\.done-chip\[aria-pressed='false'\] path \{[^}]*opacity: 0;/);
  });
  it('squiggle loader', () => {
    const d = dashes('\\.squiggle svg');
    // The squiggle path is about 80 units long; 100 leaves room.
    expectHidden(d, num(/@keyframes squiggle \{ 0% \{ stroke-dashoffset: (-?[\d.]+)/), 100);
    expectHidden(d, num(/@keyframes squiggle \{.*100% \{ stroke-dashoffset: (-?[\d.]+)/), 100);
  });
});

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const mix = (top: Rgb, under: Rgb, share: number) => top.map((c, i) => c * share + under[i] * (1 - share)) as Rgb;
function luminance(color: Rgb) {
  const [r, g, b] = color.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: Rgb, b: Rgb) {
  const [dim, bright] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dim + 0.05);
}

describe('scratch pad tab names are readable on every tab color', () => {
  const root = css.match(/:root \{([\s\S]*?)\n\}/)![1];
  const dark = css.match(/:root\[data-theme='dark'\] \{([\s\S]*?)\n\}/)![1];
  const token = (block: string, name: string) => rgb(block.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))![1]);
  const share = (rule: RegExp, name: string) => Number(css.match(rule)![1].match(new RegExp(`--${name}-mix: (\\d+)%`))![1]) / 100;
  const themes = [
    { theme: 'light', ink: token(root, 'charcoal'), block: root, pad: /\n\.pad \{([^}]*)\}/ },
    { theme: 'dark', ink: token(dark, 'ink'), block: dark, pad: /\n:root\[data-theme='dark'\] \.pad \{([^}]*)\}/ },
  ];
  it.each(themes.flatMap((t) => TAB_COLORS.map((c) => ({ ...t, ...c }))))('$name in $theme', ({ ink, block, pad, hex }) => {
    expect(contrast(ink, mix(rgb(hex), token(block, 'sheet-2'), share(pad, 'tuck')))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ink, mix(rgb(hex), token(block, 'sheet'), share(pad, 'page')))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the highlighter on what Find matched', () => {
  const root = css.match(/:root \{([\s\S]*?)\n\}/)![1];
  const dark = css.match(/:root\[data-theme='dark'\] \{([\s\S]*?)\n\}/)![1];
  const token = (block: string, name: string) => rgb(block.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))![1]);
  const themes = [
    { theme: 'light', ink: token(root, 'charcoal'), sheet: token(root, 'sheet'), strength: /\n\.find-list \{[^}]*--found-mix: (\d+)%/, stands: 1.3 },
    { theme: 'dark', ink: token(dark, 'ink'), sheet: token(dark, 'sheet'), strength: /\n:root\[data-theme='dark'\] \.find-list \{[^}]*--found-mix: (\d+)%/, stands: 2 },
  ];
  it.each(themes)('is easy to see and to read through in $theme', ({ ink, sheet, strength, stands }) => {
    const wash = mix(token(root, 'pencil'), sheet, num(strength) / 100);
    expect(contrast(ink, wash)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(wash, sheet)).toBeGreaterThanOrEqual(stands);
    expect(css).toMatch(/\.find-list mark \{[^}]*background: color-mix\(in srgb, var\(--pencil\) var\(--found-mix\), var\(--sheet\)\)/);
  });
  it('lets the line through a done title show', () => {
    expect(css).toMatch(/\.find-list mark \{[^}]*mix-blend-mode: var\(--marker-blend\)/);
  });
});

describe('the pill behind the open tab', () => {
  const root = css.match(/:root \{([\s\S]*?)\n\}/)![1];
  const dark = css.match(/:root\[data-theme='dark'\] \{([\s\S]*?)\n\}/)![1];
  const token = (block: string, name: string) => rgb(block.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))![1]);
  const themes = [
    { theme: 'light', block: root, lit: token(root, 'charcoal') },
    { theme: 'dark', block: dark, lit: token(root, 'pencil') },
  ];
  it.each(themes)('stands out from the bar and keeps every label it passes readable in $theme', ({ block, lit }) => {
    const pill = token(block, 'accent-soft');
    expect(css).toMatch(/:root\[data-theme='dark'\] \.tab\.lit \{ color: var\(--pencil\); \}/);
    expect(css).toMatch(/\n\.tab-marker \{[^}]*background: var\(--accent-soft\)/);
    expect(contrast(pill, token(block, 'sheet'))).toBeGreaterThanOrEqual(1.15);
    expect(contrast(lit, pill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token(block, 'ink-soft'), pill)).toBeGreaterThanOrEqual(4.5);
  });
});
