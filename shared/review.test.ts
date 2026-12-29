import { describe, expect, it } from 'vitest';
import { doneOnApprove, reviewEditSchemas } from './review.js';

const now = new Date('2027-02-01T12:00:00Z');
const past = '2027-01-12T04:59:00Z';
const future = '2027-02-12T18:35:00Z';

describe('reviewEditSchemas: due date', () => {
  const accepts = (due_at: string) => reviewEditSchemas.coursework_new.safeParse({ due_at }).success;

  it('refuses a year with an extra digit, however the date field kept it', () => {
    expect(accepts('0288-04-28T03:59:00.000Z')).toBe(false);
    expect(accepts('+020288-04-28T03:59:00.000Z')).toBe(false);
    expect(accepts('2028-04-28T03:59:00.000Z')).toBe(true);
    expect(accepts('2100-01-01T04:59:00.000Z')).toBe(true);
  });
});

describe('doneOnApprove', () => {
  it('marks past-due work done when nobody said otherwise', () => {
    expect(doneOnApprove({ due_at: past }, now)).toBe(true);
    expect(doneOnApprove({ due_at: future }, now)).toBe(false);
  });

  it('keeps what the user (or Canvas) set', () => {
    expect(doneOnApprove({ due_at: past, is_completed: false }, now)).toBe(false);
    expect(doneOnApprove({ due_at: future, is_completed: true }, now)).toBe(true);
  });
});

describe('office hours edited in the Inbox', () => {
  const edit = { weekdays: [1], start_time: '14:00:00', end_time: '15:30', location: null };
  const said = (change: object) => reviewEditSchemas.office_hours.safeParse({ ...edit, ...change }).error?.issues.map((i) => i.message);

  it('says in plain words what is missing', () => {
    expect(said({ weekdays: [] })).toEqual(['Pick at least one day.']);
    expect(said({ start_time: '' })).toEqual(['Choose a start and end time.']);
    expect(said({ end_time: '' })).toEqual(['Choose a start and end time.']);
    expect(said({ end_time: '14:00' })).toEqual(['The end time has to be after the start time.']);
  });

  it('takes a complete edit', () => {
    expect(said({})).toBeUndefined();
  });
});
