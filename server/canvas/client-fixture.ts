// Local-dev Canvas Calendar Feed in Canvas's own format: three courses whose codes match the seeded
// classes plus one unmatched course, with due dates relative to today.

type FixtureItem = { id: number; course: number; name: string; due: string };
const CODES: Record<number, string> = { 9101: 'CS 3500', 9102: 'MATH 2331', 9103: 'ENGW 1111', 9104: 'ORIENT' };

function dueIn(days: number, hourUtc = 4, minute = 59): string {
  const d = new Date();
  d.setUTCHours(hourUtc, minute, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

export function fixtureItems(): FixtureItem[] {
  return [
    { id: 70001, course: 9101, name: 'Homework 7: Model-View-Controller', due: dueIn(2) },
    { id: 70002, course: 9101, name: 'Lab 9', due: dueIn(4) },
    { id: 70003, course: 9101, name: 'Quiz 5', due: dueIn(6) },
    { id: 70004, course: 9101, name: 'Final Exam', due: dueIn(18, 17, 0) },
    { id: 70005, course: 9101, name: 'Homework 6', due: dueIn(-3) },
    { id: 70101, course: 9102, name: 'Problem Set 11', due: dueIn(3) },
    { id: 70102, course: 9102, name: 'Problem Set 12', due: dueIn(10) },
    { id: 70201, course: 9103, name: 'Portfolio draft', due: dueIn(5) },
    { id: 70301, course: 9104, name: 'Orientation survey', due: dueIn(1) },
  ];
}

const icsTime = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Builds the feed; `overrides` changes items by id (to simulate Canvas edits in tests). */
export function fixtureFeed(overrides: Record<number, Partial<FixtureItem>> = {}): string {
  const host = 'https://northeastern.instructure.com';
  const events = fixtureItems().map((base) => {
    const a = { ...base, ...overrides[base.id] };
    return [
      'BEGIN:VEVENT',
      `DTSTART;TZID=UTC:${icsTime(a.due).replace('Z', '')}`,
      `SUMMARY:${a.name} [${CODES[a.course]}]`,
      `URL;VALUE=URI:${host}/calendar?include_contexts=course_${a.course}&month=01&year=2027#assignment_${a.id}`,
      `UID:event-assignment-${a.id}`,
      'END:VEVENT',
    ].join('\r\n');
  });
  // A course calendar event (not an assignment): sync must skip it.
  events.push(['BEGIN:VEVENT', `DTSTART:${icsTime(dueIn(1, 15, 0))}`, 'SUMMARY:Review session [CS 3500]',
    `URL;VALUE=URI:${host}/calendar?include_contexts=course_9101&month=01&year=2027#calendar_event_501`, 'UID:event-calendar-event-501', 'END:VEVENT'].join('\r\n'));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Instructure//Canvas//EN', ...events, 'END:VCALENDAR', ''].join('\r\n');
}
