import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MAX_COURSEWORK, MAX_PATTERNS, packClass, payloadOf, pickSemester, sameClassName, unpackClass, type ShareInput } from './class-share.js';
import { utcToZoned, zonedToUtc } from './time.js';

const NY = 'America/New_York';
const read = (link: string) => inflateRawSync(Buffer.from(link, 'base64url')).toString('utf8');
const link = (json: string) => deflateRawSync(Buffer.from(json)).toString('base64url');

const pattern = { kind: 'meeting', weekdays: [1, 3], start_time: '14:00:00', end_time: '15:15:00', location: 'Room 4' };
const work = (title: string, date: string, extra: Partial<ShareInput['coursework'][number]> = {}) =>
  ({ title, kind: 'assignment', due_at: zonedToUtc(date, '23:59', NY).toISOString(), duration_minutes: null, ...extra });
const input = (over: Partial<ShareInput> = {}): ShareInput => ({
  cls: { name: 'CS 3500 Design', teacher: 'Dr. Rivera', teacher_email: 'rivera@example.edu', location: 'Hall 101', start_date: '2027-01-11', end_date: '2027-04-28', class_patterns: [pattern] },
  semester: { name: 'Spring 2027', start_date: '2027-01-11', end_date: '2027-05-01' },
  coursework: [work('Homework 1', '2027-01-22')],
  ...over,
});
const wire = async () => JSON.parse(read(await packClass(input()))) as Record<string, unknown>;

describe('a shared class link', () => {
  it('carries the class, its patterns, semester and coursework', async () => {
    const officeHours = { kind: 'office_hours', weekdays: [5], start_time: '09:30:00', end_time: '10:30:00', location: null };
    const source = input();
    source.cls.class_patterns = [pattern, officeHours];
    source.coursework.push({ title: 'Midterm', kind: 'exam', due_at: '2027-03-02T23:00:00+00:00', duration_minutes: 100 });
    expect(await unpackClass(await packClass(source))).toEqual({
      name: 'CS 3500 Design', teacher: 'Dr. Rivera', teacherEmail: 'rivera@example.edu', location: 'Hall 101', startDate: '2027-01-11', endDate: '2027-04-28',
      patterns: [
        { kind: 'meeting', weekdays: [1, 3], startTime: '14:00', endTime: '15:15', location: 'Room 4' },
        { kind: 'office_hours', weekdays: [5], startTime: '09:30', endTime: '10:30', location: null },
      ],
      semester: { name: 'Spring 2027', startDate: '2027-01-11', endDate: '2027-05-01' },
      coursework: [
        { title: 'Homework 1', kind: 'assignment', dueAt: '2027-01-23T04:59:00.000Z', minutes: null },
        { title: 'Midterm', kind: 'exam', dueAt: '2027-03-02T23:00:00.000Z', minutes: 100 },
      ],
    });
  });

  it('keeps 11:59pm on its day on both sides of a daylight-saving change', async () => {
    const days = ['2027-03-13', '2027-03-14', '2027-03-15', '2027-11-07'];
    const source = input({ coursework: days.map((d) => work(d, d)) });
    source.coursework[0].due_at = zonedToUtc('2027-03-13', '23:59:59', NY).toISOString();
    const out = await unpackClass(await packClass(source));
    expect(out!.coursework.map((w) => utcToZoned(new Date(w.dueAt), NY))).toMatchObject(days.map((date) => ({ date, time: '23:59' })));
  });

  it('leaks nothing from rows with extra fields', async () => {
    const extra = {
      id: 'SECRET-id', user_id: 'SECRET-user', color: 'SECRET-color', syllabus_path: 'SECRET/syllabus.pdf', teacher_phone: 'SECRET-phone',
      details: 'SECRET notes', progress: 73, is_completed: true, completed_at: 'SECRET-done', score: 'SECRET-score',
      canvas_assignment_id: 4242, canvas_url: 'https://SECRET.example', canvas_fingerprint: 'SECRET-print',
    };
    const source = input();
    const leaky: ShareInput = {
      cls: { ...source.cls, ...extra, class_patterns: [{ ...pattern, ...extra }] },
      semester: { ...source.semester, ...extra },
      coursework: [{ ...source.coursework[0], ...extra }],
    };
    expect(read(await packClass(leaky))).toBe(read(await packClass(source)));
    expect(read(await packClass(leaky))).not.toMatch(/SECRET|4242/);
    expect(JSON.stringify(payloadOf(leaky))).not.toMatch(/SECRET|4242/);
  });

  it('stays under 4 KB for a class with 40 items', async () => {
    const topics = ['Recursion', 'Interfaces', 'Testing', 'Immutability', 'Iterators', 'Model view controller', 'Graphs', 'Streams'];
    const coursework = Array.from({ length: 40 }, (_, i) =>
      work(`Homework ${i + 1}: ${topics[(i * 3) % topics.length]} and ${topics[(i * 5 + 1) % topics.length]}`, `2027-0${1 + (i % 4)}-${String(11 + (i % 17)).padStart(2, '0')}`));
    const url = `https://penciledd.vercel.app/classes/add#${await packClass(input({ coursework }))}`;
    expect(url.length).toBeLessThan(4096);
  });

  it('trims what is too long or unusable so the link still opens', async () => {
    const source = input({
      coursework: Array.from({ length: MAX_COURSEWORK + 5 }, (_, i) => work(`Item ${i}`, '2027-02-01', { duration_minutes: 0 })),
    });
    source.cls.name = `A${'😀'.repeat(400)}`;
    source.cls.teacher = 'Ada\u0000\nLovelace';
    source.cls.teacher_email = 'ada@example.edu?bcc=x@evil.test';
    source.cls.location = '   ';
    source.cls.class_patterns = Array.from({ length: MAX_PATTERNS + 3 }, () => pattern);
    const out = (await unpackClass(await packClass(source)))!;
    expect(out.name.length).toBeLessThanOrEqual(200);
    expect(out.name).not.toMatch(/\p{Cs}/u);
    expect(out).toMatchObject({ teacher: 'Ada Lovelace', teacherEmail: null, location: null });
    expect(out.patterns).toHaveLength(MAX_PATTERNS);
    expect(out.coursework).toHaveLength(MAX_COURSEWORK);
    expect(out.coursework[0].minutes).toBeNull();
  });
});

describe('a hostile or damaged link', () => {
  it('reads as nothing when it is not a link at all', async () => {
    const good = await packClass(input());
    for (const bad of ['', 'hello', '!!!', 'a', good.slice(0, -12), `${good}%20`, link('not json'), link('null'), link('{"v":1}'), 'A'.repeat(200_000)]) {
      expect(await unpackClass(bad)).toBeNull();
    }
  });

  it('reads as nothing when any field is out of bounds', async () => {
    const base = await wire();
    const cls = base.c as unknown[];
    const [p] = base.p as unknown[][];
    const [w] = base.w as unknown[][];
    const at = (list: unknown[], i: number, value: unknown) => list.map((x, j) => (j === i ? value : x));
    const bad = [
      { ...base, v: 2 },
      { ...base, extra: true },
      { ...base, c: at(cls, 0, '') },
      { ...base, c: at(cls, 0, 'x'.repeat(201)) },
      { ...base, c: at(cls, 0, 'a\u0000b') },
      { ...base, c: at(cls, 0, '\ud800') },
      { ...base, c: at(cls, 2, 'javascript:alert(1)') },
      { ...base, c: at(cls, 2, 'a@example.edu?body=hi') },
      { ...base, c: at(cls, 4, '2027-02-30') },
      { ...base, c: at(cls, 5, '2026-01-01') },
      { ...base, c: at(cls, 5, '2099-01-01') },
      { ...base, c: [...cls, 'more'] },
      { ...base, p: Array(MAX_PATTERNS + 1).fill(p) },
      { ...base, p: [at(p, 1, [])] },
      { ...base, p: [at(p, 1, [7])] },
      { ...base, p: [at(p, 1, [1, 1])] },
      { ...base, p: [at(p, 3, p[2])] },
      { ...base, p: [at(p, 2, '25:00')] },
      { ...base, w: Array(MAX_COURSEWORK + 1).fill(w) },
      { ...base, w: [at(w, 1, 9)] },
      { ...base, w: [at(w, 2, 1e15)] },
      { ...base, w: [at(w, 3, -5)] },
      { ...base, s: ['', '2027-01-11', '2027-05-01'] },
    ];
    for (const value of bad) expect(await unpackClass(link(JSON.stringify(value)))).toBeNull();
    expect(await unpackClass(link(JSON.stringify(base)))).not.toBeNull();
  });

  it('stops unpacking a link that inflates past 200 KB', async () => {
    const json = JSON.stringify(await wire());
    expect(await unpackClass(link(json + ' '.repeat(150 * 1024)))).not.toBeNull();
    const bomb = link(json + ' '.repeat(20 * 1024 * 1024));
    expect(bomb.length).toBeLessThan(100_000);
    expect(await unpackClass(bomb)).toBeNull();
  });
});

describe('dates a classmate could not open', () => {
  it('leaves out a due date with a mistyped year, so the link still opens', async () => {
    const source = input({ coursework: [work('Homework 1', '2027-01-22'), work('Typo', '0027-01-22')] });
    expect(payloadOf(source).coursework.map((w) => w.title)).toEqual(['Homework 1']);
    expect((await unpackClass(await packClass(source)))!.coursework.map((w) => w.title)).toEqual(['Homework 1']);
  });

  it('makes no link when the semester is longer than a link can carry', async () => {
    await expect(packClass(input({ semester: { name: 'Typo', start_date: '2024-01-01', end_date: '2027-05-01' } }))).rejects.toThrow();
  });
});

describe('where a shared class goes', () => {
  const sem = (id: string, start_date: string, end_date: string) => ({ id, start_date, end_date });
  const cls = { startDate: '2027-01-11', endDate: '2027-04-28' };

  it('picks the semester sharing the most days with the class', () => {
    const semesters = [sem('fall', '2026-09-01', '2027-01-15'), sem('spring', '2027-01-04', '2027-05-01'), sem('summer', '2027-05-03', '2027-08-01')];
    expect(pickSemester(semesters, cls)).toBe('spring');
  });

  it('picks none when no semester overlaps, and counts a single shared day', () => {
    expect(pickSemester([sem('fall', '2026-09-01', '2026-12-18')], cls)).toBeNull();
    expect(pickSemester([sem('fall', '2026-09-01', '2027-01-11')], cls)).toBe('fall');
  });

  it('knows a class by its name, whatever the case and spacing', () => {
    expect(sameClassName('CS 3500  Design ', 'cs 3500 design')).toBe(true);
    expect(sameClassName('CS 3500', 'CS 3501')).toBe(false);
  });
});
