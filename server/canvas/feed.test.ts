import { describe, expect, it } from 'vitest';
import { checkFeedUrl, feedHint } from './client.js';
import { fixtureFeed } from './client-fixture.js';
import { parseCanvasFeed } from './feed.js';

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
