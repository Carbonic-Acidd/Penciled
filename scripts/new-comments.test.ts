import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no type declarations
import { newComments } from './new-comments.mjs';

const diff = (file: string, ...lines: string[]) => `+++ b/${file}\n${lines.join('\n')}`;

describe('newComments', () => {
  it('finds added line, block, JSX, CSS and trailing comments', () => {
    expect(newComments(diff('src/a.ts', '+// why', '+  /** doc */', '+const x = 1; // note'))).toEqual([
      'src/a.ts: // why',
      'src/a.ts: /** doc */',
      'src/a.ts: const x = 1; // note',
    ]);
    expect(newComments(diff('src/b.tsx', '+  {/* hidden */}'))).toEqual(['src/b.tsx: {/* hidden */}']);
    expect(newComments(diff('src/app/styles.css', '+/* section */'))).toEqual(['src/app/styles.css: /* section */']);
  });

  it('allows eslint-disable and @ts-expect-error lines', () => {
    expect(newComments(diff('src/a.ts', '+  // eslint-disable-next-line no-console', '+// @ts-expect-error untyped'))).toEqual([]);
  });

  it('ignores URLs, globs, removed lines and files that are not code', () => {
    expect(newComments(diff('server/a.ts', "+fetch('https://example.com');", "+glob('**/*.ts');", '-// gone', ' // kept'))).toEqual([]);
    expect(newComments(diff('tests/notes.md', '+// prose'))).toEqual([]);
    expect(newComments('+++ /dev/null\n+// deleted')).toEqual([]);
  });

  it('reports each file by its own path', () => {
    expect(newComments(`${diff('src/a.ts', '+ok')}\n${diff('api/b.ts', '+// here')}`)).toEqual(['api/b.ts: // here']);
  });
});
