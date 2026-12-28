import { describe, expect, test } from 'vitest';
import { findLinks, togglePlain } from './find-links';

const hrefs = (text: string) => findLinks(text).map((l) => l.href);
const labels = (text: string) => findLinks(text).map((l) => l.label);

describe('links in a note', () => {
  test.each([
    ['https://zoom.us/j/123', 'https://zoom.us/j/123'],
    ['HTTP://Example.com', 'http://example.com/'],
    ['www.northeastern.edu', 'https://www.northeastern.edu/'],
    ['zoom.us/j/123', 'https://zoom.us/j/123'],
    ['docs.google.com/document/d/1aB_c-/edit?usp=sharing#h', 'https://docs.google.com/document/d/1aB_c-/edit?usp=sharing#h'],
    ['Zoom.us', 'https://zoom.us/'],
    ['forms.gle/AbC123', 'https://forms.gle/AbC123'],
    ['youtu.be/abc', 'https://youtu.be/abc'],
    ['http://localhost:5173/x', 'http://localhost:5173/x'],
    ['prof@northeastern.edu', 'mailto:prof@northeastern.edu'],
    ['mailto:prof@northeastern.edu', 'mailto:prof@northeastern.edu'],
    ['Zoom:https://zoom.us/j/1', 'https://zoom.us/j/1'],
    ['[zoom.us](https://zoom.us/j/1)', 'https://zoom.us/j/1'],
    ['☒ form: <https://forms.gle/x>', 'https://forms.gle/x'],
    ['-zoom.us/j/1', 'https://zoom.us/j/1'],
    ['-www.a.com', 'https://www.a.com/'],
    ['•https://a.com/b', 'https://a.com/b'],
    ['–zoom.us', 'https://zoom.us/'],
    ['`https://a.com/b`', 'https://a.com/b'],
    ['https://a.com/b—due Friday', 'https://a.com/b'],
    ['mailto:prof@neu.edu?bcc=evil@evil.com', 'mailto:prof@neu.edu'],
    ['prof@neu.edu?to=evil@evil.com', 'mailto:prof@neu.edu'],
  ])('finds %s', (text, href) => {
    expect(hrefs(text)).toEqual([href]);
  });

  test.each([
    '3.5', '3.5/4.0', 'e.g.', 'i.e., p.m./a.m.', 'hw1.pdf', 'main.py', 'main.py/utils.py', 'v2.0', 'me.then', 'Node.js', 'ASP.NET', 'and/or', 'etc...', '@Sam', 'a@b', 'https://', 'http://?', 'www.', 'zoom.us@evil.com/j/1', 'Dr.Smith/TA', '--', '-5',
  ])('leaves %s alone', (text) => {
    expect(hrefs(text)).toEqual([]);
  });

  test.each([
    'javascript:alert(1)',
    'JavaScript://zoom.us/%0aalert(1)',
    "javascript:location='https://evil.com'",
    'data:text/html,<script>alert(1)</script>',
    'data:text/html;base64,PHNjcmlwdD4=',
    'vbscript:msgbox',
    'file:///etc/passwd',
    'blob:https://zoom.us/abc',
    'ftp://files.example.com/a',
    'tel:+16175550100',
    'zoommtg://zoom.us/join',
  ])('never links %s', (text) => {
    expect(hrefs(text)).toEqual([]);
  });

  test('drops trailing punctuation and unmatched brackets, keeps balanced ones', () => {
    expect(hrefs('Go to zoom.us/j/1. Or (https://a.com/b), then "c.org/d"! [e.com/f]; g.com/h?')).toEqual([
      'https://zoom.us/j/1', 'https://a.com/b', 'https://c.org/d', 'https://e.com/f', 'https://g.com/h',
    ]);
    expect(hrefs('(see wikipedia.org/wiki/Mercury_(planet))')).toEqual(['https://wikipedia.org/wiki/Mercury_(planet)']);
  });

  test('names each link by the host that will really open', () => {
    expect(labels('https://zoom.us@evil.com/j/1')).toEqual(['evil.com']);
    expect(labels('https://zoom.us:pass@evil.com')).toEqual(['evil.com']);
    expect(labels('https://аpple.com/id')).toEqual(['xn--pple-43d.com']);
    expect(labels('me@аpple.com')).toEqual(['me@xn--pple-43d.com']);
    expect(labels('https://zoom.us\\@evil.com')).toEqual(['zoom.us']);
    expect(labels('www.google.com')).toEqual(['google.com']);
    expect(labels('http://a.com:8080/x')).toEqual(['a.com:8080']);
  });

  test('shortens a very long name from the front, so the real domain stays', () => {
    const [link] = findLinks(`https://zoom.us.${'a'.repeat(40)}.evil.com/${'q'.repeat(200)}`);
    expect(link.label.length).toBeLessThanOrEqual(24);
    expect(link.label.startsWith('…')).toBe(true);
    expect(link.label.endsWith('.evil.com')).toBe(true);
    expect(link.href).toContain('q'.repeat(200));
  });

  test('never throws on hostile text', () => {
    expect(hrefs('50%@b.com a%E2%80%AE@b.com mailto:a%@b.com')).toEqual([]);
    expect(hrefs(`zoom.us/j/1${'.'.repeat(100_000)}`)).toEqual(['https://zoom.us/j/1']);
  });

  test('stays quick on a long run of brackets', () => {
    const began = performance.now();
    expect(hrefs(`zoom.us/${')'.repeat(100_000)} b.com`)).toEqual(['https://zoom.us/', 'https://b.com/']);
    expect(performance.now() - began).toBeLessThan(500);
  });

  test('splits two links joined by a comma', () => {
    expect(hrefs('https://a.com,https://b.com/x')).toEqual(['https://a.com/', 'https://b.com/x']);
  });

  test('finds every place the same link is typed', () => {
    expect(hrefs('zoom.us/j/1 and zoom.us/j/1')).toEqual(['https://zoom.us/j/1', 'https://zoom.us/j/1']);
  });

  test('knows where each link sits in the note', () => {
    const text = 'a zoom.us/j/1, b (c.com)';
    const links = findLinks(text);
    expect(links.map((l) => text.slice(l.start, l.end))).toEqual(['zoom.us/j/1', 'c.com']);
  });

  test.each(['hw.co', '(see hw.co).', 'form: https://forms.gle/x, then', '[zoom.us](https://zoom.us/j/1)', '𝒜b.com', 'Email prof@neu.edu!'])('turns the link in %s off and back on', (text) => {
    const [link] = findLinks(text);
    const off = togglePlain(text, link);
    expect(off.replaceAll('\u200c', '')).toBe(text);
    const [plain] = findLinks(off);
    expect(plain).toEqual({ ...link, end: link.end + 1, plain: true });
    expect(togglePlain(off, plain)).toBe(text);
  });

  test('turning off one of two links joined by a comma leaves the other', () => {
    const text = 'https://a.com,https://b.com/x';
    const off = togglePlain(text, findLinks(text)[1]);
    expect(findLinks(off).map((l) => [l.href, l.plain])).toEqual([['https://a.com/', false], ['https://b.com/x', true]]);
  });

  test('turning one link off leaves the same word elsewhere a link', () => {
    const text = 'hw.co and hw.co';
    expect(findLinks(togglePlain(text, findLinks(text)[1])).map((l) => l.plain)).toEqual([false, true]);
  });
});
