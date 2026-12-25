import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, it } from 'vitest';

const out = mkdtempSync(path.join(os.tmpdir(), 'penciled-build-'));
const read = (file: string) => readFileSync(path.join(out, file), 'utf8');
const kb = (files: string[]) => files.reduce((sum, file) => sum + gzipSync(read(file)).length, 0) / 1000;
const imports = (file: string) => [...read(file).matchAll(/\bfrom"\.\/([^"]+\.js)"|\bimport"\.\/([^"]+\.js)"/g)].map((m) => `assets/${m[1] ?? m[2]}`);
const withImports = (file: string, seen = new Set<string>()): string[] => {
  if (seen.has(file)) return [];
  seen.add(file);
  imports(file).forEach((next) => withImports(next, seen));
  return [...seen];
};
let html = '';
let entry: string[] = [];

beforeAll(() => {
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', out, '--logLevel', 'error'], {
    env: { ...process.env, NODE_ENV: 'production', VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' },
  });
  html = read('index.html');
  entry = withImports(html.match(/<script type="module"[^>]*src="\/([^"]+)"/)![1]);
}, 120_000);
afterAll(() => rmSync(out, { recursive: true, force: true }));

it('draws the sign-in screen from the page itself, with the built logo', () => {
  const login = html.match(/<template id="login">(.*?)<\/template>/s)![1];
  expect(login).toContain('name="password"');
  expect(login).toContain('Sign in');
  expect(login).not.toContain('/src/');
});

it('keeps the first script to React and the sign-in screen', () => {
  expect(kb(entry)).toBeLessThan(80);
});

it('keeps what the calendar needs before it draws small', () => {
  const files = JSON.parse(html.match(/\}\)\((\[.*?\])\)<\/script>/s)![1]) as string[];
  const app = files.map((file) => file.slice(1)).filter((file) => !/auth-client|row-changes/.test(file));
  expect(kb([...entry, ...app])).toBeLessThan(140);
});

it('saves every script for offline', () => {
  const scripts = readdirSync(path.join(out, 'assets')).filter((file) => file.endsWith('.js'));
  const worker = read('sw.js');
  expect(scripts.length).toBeGreaterThan(5);
  expect(scripts.filter((file) => !worker.includes(`assets/${file}`))).toEqual([]);
});
