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

  describe('a comment moved to another file', () => {
    const change = (file: string, ...lines: string[]) => `--- a/${file}\n+++ b/${file}\n${lines.join('\n')}`;
    const both = (...changes: string[]) => newComments(changes.join('\n'));

    it('is allowed when the whole comment left a file of the same type', () => {
      expect(both(change('src/a.css', '-/* The bar dims', '-   with the page. */'), change('src/b.css', '+/* The bar dims', '+   with the page. */'))).toEqual([]);
      expect(both(change('src/b.ts', '+// Never', '+// call this twice.'), change('src/a.ts', '-// Never', '-// call this twice.'))).toEqual([]);
      expect(both('--- a/src/a.css\n+++ /dev/null\n-/* why */', change('src/b.css', '+/* why */'))).toEqual([]);
    });

    it('is reported when its body was reworded', () => {
      expect(both(change('src/a.css', '-/* The bar dims', '-   with the page. */'), change('src/b.css', '+/* The bar dims', '+   never. */'))).toEqual(['src/b.css: /* The bar dims']);
      expect(both(change('src/a.ts', '-/**', '- * Fades out.', '- */'), change('src/b.ts', '+/**', '+ * Never fades.', '+ */'))).toEqual(['src/b.ts: /**']);
    });

    it('does not let an unrelated JSDoc in because another one was deleted', () => {
      expect(both(change('src/a.ts', '-/**', '- * Old words.', '- */', '-gone();'), change('server/b.ts', '+/**', '+ * New words.', '+ */'))).toEqual(['server/b.ts: /**']);
    });

    it('is reported when it came from another type of file', () => {
      expect(both(change('src/a.css', '-/* why */'), change('api/b.ts', '+/* why */'))).toEqual(['api/b.ts: /* why */']);
      expect(both(change('src/a.ts', '-// why'), change('src/b.tsx', '+// why'))).toEqual(['src/b.tsx: // why']);
      expect(both('--- a/notes.md\n+++ /dev/null\n-/* why */', change('src/b.css', '+/* why */'))).toEqual(['src/b.css: /* why */']);
    });

    it('is reported when only part of it moved, or it joined another comment', () => {
      expect(both(change('src/a.ts', ' // Never', '-// call this twice.'), change('src/b.ts', '+// call this twice.'))).toEqual(['src/b.ts: // call this twice.']);
      expect(both(change('src/a.ts', '-// call this twice.'), change('src/b.ts', ' // Never', '+// call this twice.'))).toEqual(['src/b.ts: // call this twice.']);
      expect(both(change('src/a.ts', '-/* Fades', '    out. */'), change('src/b.ts', '+/* Fades', '    in. */'))).toEqual(['src/b.ts: /* Fades']);
    });

    it('is allowed once per copy that left', () => {
      expect(both(change('src/a.css', '-/* why */'), change('src/b.css', '+/* why */', '+.b {}', '+/* why */'))).toEqual(['src/b.css: /* why */']);
    });
  });

  it('reports each file by its own path', () => {
    expect(newComments(`${diff('src/a.ts', '+ok')}\n${diff('api/b.ts', '+// here')}`)).toEqual(['api/b.ts: // here']);
  });
});
