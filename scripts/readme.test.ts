import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('shows only images that exist in the README', () => {
  const images = [...readFileSync('README.md', 'utf8').matchAll(/\bsrc(?:set)?="(?!https?:)([^"]+)"/g)].map(([, path]) => path);
  expect(images).not.toEqual([]);
  expect(images.filter((path) => !existsSync(path))).toEqual([]);
});
