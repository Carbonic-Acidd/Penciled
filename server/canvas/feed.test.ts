import { lookup } from 'node:dns/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkFeedUrl, feedHint, fetchFeed } from './client.js';
import { fixtureFeed } from './client-fixture.js';
import { parseCanvasFeed } from './feed.js';

vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }));

const H = 'https://northeastern.instructure.com';
// Shaped like canvas-lms CalendarEvent::IcalEvent output, including a folded line and escapes.
const FEED = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Instructure//Canvas//EN',
  'BEGIN:VEVENT', 'DTSTART;TZID=UTC:20261218T045900', 'SUMMARY:Homework 7\\, part 1 [CS3500.12345.202710]',
  `URL;VALUE=URI:${H}/calendar?include_contexts=course_9101&month=12&year=2026#assignment_70001`,
  'UID:event-assignment-70001', 'END:VEVENT',
  // Section override: different UID, the assignment id stays in the URL.
  'BEGIN:VEVENT', 'DTSTART:20261220T170000Z', 'SUMMARY:Lab 9 (Section 2) [MATH 2331]',
  `URL;VALUE=URI:${H}/calendar?include_contexts=course_9102&month=12&ye`, ' ar=2026#assignment_70002',
  'UID:event-assignment-override-555', 'END:VEVENT',
  // All-day due date across the March DST change: due 11:59pm New York time.
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270315', 'SUMMARY:Midterm [CS3500.12345.202710]',
  `URL;VALUE=URI:${H}/calendar?include_contexts=course_9101&month=03&year=2027#assignment_70003`,
  'UID:event-assignment-70003', 'END:VEVENT',
  // A course calendar event and a personal event: not assignments.
  'BEGIN:VEVENT', 'DTSTART:20261219T150000Z', 'SUMMARY:Review session [CS3500.12345.202710]',
  `URL;VALUE=URI:${H}/calendar?include_contexts=course_9101&month=12&year=2026#calendar_event_9`, 'UID:event-calendar-event-9', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART:20261219T150000Z', 'SUMMARY:Dentist',
  `URL;VALUE=URI:${H}/calendar?include_contexts=user_1&month=12&year=2026#calendar_event_10`, 'UID:event-calendar-event-10', 'END:VEVENT',
  'END:VCALENDAR', '',
].join('\r\n');

describe('parseCanvasFeed', () => {
  const { courses, assignments } = parseCanvasFeed(FEED, 'America/New_York');

  it('reads assignments with their course, unescaped title and a direct Canvas link', () => {
    expect(assignments).toEqual([
      { id: 70001, course_id: 9101, name: 'Homework 7, part 1', due_at: '2026-12-18T04:59:00.000Z', html_url: `${H}/courses/9101/assignments/70001` },
      { id: 70002, course_id: 9102, name: 'Lab 9 (Section 2)', due_at: '2026-12-20T17:00:00.000Z', html_url: `${H}/courses/9102/assignments/70002` },
      { id: 70003, course_id: 9101, name: 'Midterm', due_at: '2027-03-16T03:59:00.000Z', html_url: `${H}/courses/9101/assignments/70003` },
    ]);
  });

  it('collects each course once with its course code', () => {
    expect(courses).toEqual([{ id: 9101, code: 'CS3500.12345.202710' }, { id: 9102, code: 'MATH 2331' }]);
  });

  it('reads the local-dev fixture feed and skips its calendar event', () => {
    const fixture = parseCanvasFeed(fixtureFeed({ 70002: { name: 'Lab 9b' } }), 'America/New_York');
    expect(fixture.assignments).toHaveLength(9);
    expect(fixture.assignments.find((a) => a.id === 70002)!.name).toBe('Lab 9b');
    expect(fixture.courses.map((c) => c.code)).toEqual(['CS 3500', 'MATH 2331', 'ENGW 1111', 'ORIENT']);
  });
});

describe('checkFeedUrl', () => {
  it('accepts a Canvas Calendar Feed link', () => {
    expect(checkFeedUrl(` ${H}/feeds/calendars/user_AbC123.ics `)).toBe(`${H}/feeds/calendars/user_AbC123.ics`);
  });
  it.each([
    'http://northeastern.instructure.com/feeds/calendars/user_AbC123.ics',
    `${H}/api/v1/courses`,
    'https://127.0.0.1/feeds/calendars/user_a.ics',
    'https://localhost/feeds/calendars/user_a.ics',
    'https://evil.example:8443/feeds/calendars/user_a.ics',
    'not a url',
  ])('rejects %s', (url) => {
    expect(() => checkFeedUrl(url)).toThrow(/Calendar Feed link/);
  });
});

describe('feedHint', () => {
  it('shows the host and the last 4 characters, not the token', () => {
    const hint = feedHint(`${H}/feeds/calendars/user_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789wxyz.ics`);
    expect(hint).toBe('northeastern.instructure.com/feeds/calendars/…wxyz.ics');
    expect(hint).not.toContain('AbCd');
  });
});

describe('fetchFeed', () => {
  const link = `${H}/feeds/calendars/user_AbC123.ics`;
  const resolves = (...addresses: string[]) =>
    vi.mocked(lookup).mockResolvedValue(addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })) as never);
  afterEach(() => vi.unstubAllGlobals());

  it.each(['10.0.0.5', '127.0.0.1', '169.254.169.254', '192.168.1.1', '172.16.0.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.5', '64:ff9b::a00:5', '2002:a00:5::1', '198.18.0.1', '224.0.0.1', '240.0.0.1', 'fec0::1'])(
    'refuses a host that resolves to %s',
    async (address) => {
      resolves('93.184.216.34', address);
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);
      await expect(fetchFeed(link)).rejects.toMatchObject({ status: 400 });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('reads a feed from a public host', async () => {
    resolves('93.184.216.34', '2606:2800:220:1::1');
    vi.stubGlobal('fetch', async () => new Response(FEED));
    await expect(fetchFeed(link)).resolves.toBe(FEED);
  });

  it('reads a feed that starts with a byte order mark', async () => {
    resolves('93.184.216.34');
    vi.stubGlobal('fetch', async () => new Response(`\uFEFF${FEED}`));
    await expect(fetchFeed(link)).resolves.toBe(FEED);
  });

  it('stops reading a feed once it passes 5 MB', async () => {
    resolves('93.184.216.34');
    let pulls = 0;
    const endless = new ReadableStream<Uint8Array>({ pull: (c) => void (pulls++, c.enqueue(new Uint8Array(1024 * 1024).fill(65))) });
    vi.stubGlobal('fetch', async () => new Response(endless));
    await expect(fetchFeed(link)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/too big/) });
    expect(pulls).toBeLessThanOrEqual(7);
  });

  it('treats a read that times out partway as Canvas not answering', async () => {
    resolves('93.184.216.34');
    const stalled = new ReadableStream<Uint8Array>({
      start: (c) => c.enqueue(new TextEncoder().encode('BEGIN:VCALENDAR')),
      pull: (c) => c.error(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
    });
    vi.stubGlobal('fetch', async () => new Response(stalled));
    await expect(fetchFeed(link)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/Couldn't reach Canvas/) });
  });
});
