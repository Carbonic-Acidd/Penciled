import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from './context.js';
import { parseRequests } from './parser.js';
import { planRuleRequest, resolveAction } from './resolve.js';
import { takeLink, tidyPlace, tidyTitle } from './tidy-title.js';

vi.mock('../gemini.js', () => ({ geminiEnabled: () => false, geminiJson: async () => null }));

const tz = 'America/New_York';
const now = new Date('2027-01-12T15:15:00Z');
const snap: Snapshot = { tz, today: '2027-01-12', now, semester: null, past: [], saved: [], classes: [], allClasses: [], events: [], coursework: [], completions: [] };
const added = (text: string, from: Snapshot = snap) =>
  planRuleRequest(parseRequests(text, now, tz)[0], from, true).map((p) => (p.action === 'add' ? [p.title, p.location] : [p.title]))[0];

describe('a sentence lands on the calendar as a calendar entry', () => {
  it.each([
    ['put dentist on my calendar for thursday at 3', 'Dentist'],
    ['please add a dentist appointment on thursday at 3 pm thanks', 'Dentist appointment'],
    ['thursday 3pm: dentist', 'Dentist'],
    ['dentist, thursday, 3pm', 'Dentist'],
    ['gym @7pm tmrw', 'Gym'],
    ['remind me to call mom tomorrow at 5', 'Call mom'],
    ['remind me about rent on friday', 'Rent'],
    ["don't forget dentist thursday 3pm", 'Dentist'],
    ['don’t forget to email prof tomorrow', 'Email prof'],
    ['can you add dentist thursday 3pm', 'Dentist'],
    ['hey could you put a haircut on my calendar friday at 2', 'Haircut'],
    ['i need to go to the dentist on thursday at 3', 'Go to the dentist'],
    ['i have to call mom tomorrow at 5', 'Call mom'],
    ['i gotta study tomorrow at 5', 'Study'],
    ["i'm going to the gym tomorrow at 6pm", 'Gym'],
    ["there's a party friday at 9pm", 'Party'],
    ['add gym to my calendar tomorrow at 6pm', 'Gym'],
    ['schedule a meeting with alex for friday at 2', 'Meeting with alex'],
    ['put dentist in my schedule thursday at 3', 'Dentist'],
    ['add movie night to the calendar friday 8pm', 'Movie night'],
    ['dentist thursday 3pm pls', 'Dentist'],
    ['dentist thursday 3pm thank you!', 'Dentist'],
    ['lunch with sam friday noon lol', 'Lunch with sam'],
    ['DENTIST THURSDAY 3PM!!!', 'Dentist'],
    ['ACM MEETING THURSDAY 6PM', 'ACM meeting'],
    ['CALL MOM TOMORROW AT 5', 'Call mom'],
    ['NSBE THURSDAY 6PM', 'NSBE'],
    ['MATH 2341 REVIEW FRIDAY 4PM', 'MATH 2341 review'],
    ['dentist thursday 3pm 😬', 'Dentist 😬'],
    ['iPhone repair friday at 1pm', 'iPhone repair'],
    ['dentist thursday 3pm ty', 'Dentist'],
    ["don't forget to pick up ty friday at 5", 'Pick up ty'],
    ['call ty thursday 3pm', 'Call ty'],
    ['put A Quiet Place screening on my calendar friday 8pm', 'A Quiet Place screening'],
    ['add a CS study session friday 2pm', 'CS study session'],
    ["i'm going to Boston friday", "I'm going to Boston"],
    ["i've got to renew my passport friday", 'Renew my passport'],
    ["check what's on my calendar friday", "Check what's on my calendar"],
    ['add/drop deadline friday', 'Add/drop deadline'],
  ])('"%s" is "%s"', (text, title) => {
    expect(added(text)).toEqual([title, null]);
  });

  it.each([
    'Add Math club', 'Remind Me band concert', 'Please Please Me listening party', 'Thanks for Giving dinner', 'Put option seminar',
    'Schedule planning workshop', "Don't Look Up screening", 'Can You Dig It concert', 'I have a dream speech', 'Dinner with ty',
    'Write thank you notes', 'Say please', 'Give thanks', 'Put away laundry', 'Add drop deadline', 'Hey Jude singalong',
    'Midterm review (midterm)', 'C++ workshop', 'Q&A', 'Office hours #3', '1:1 with Sam', "what's next?", 'ACM', 'Talk on the calendar reform',
    'Sam’s birthday 🎉🎉', 'iPhone repair', 'A Quiet Place screening', 'GYM with Sam', 'Put it on my calendar', 'I need to be',
  ])('keeps "%s" whole', (title) => {
    expect(tidyTitle(title)).toBe(title);
  });

  it('cuts only stray punctuation', () => {
    expect(tidyTitle(': dentist ()')).toBe('Dentist');
    expect(tidyTitle('Gym @')).toBe('Gym');
    expect(tidyTitle('Lunch  with Sam -')).toBe('Lunch with Sam');
    expect(tidyTitle('Party :)')).toBe('Party :)');
  });

  it('is not a place when the sentence only said "my calendar", and loses a thank you', () => {
    expect(tidyPlace('my schedule')).toBeNull();
    expect(tidyPlace('the calendar')).toBeNull();
    expect(tidyPlace('Cabot thanks')).toBe('Cabot');
    expect(tidyPlace('Snell Library')).toBe('Snell Library');
  });

  it('moves a web link to the location, character for character', () => {
    const link = 'https://northeastern.zoom.us/j/123?pwd=AbC9xTn';
    expect(added(`zoom call ${link} thursday 2pm`)).toEqual(['Zoom call', link]);
    expect(added(`${link} zoom call thursday 2pm`)).toEqual(['Zoom call', link]);
  });

  it('leaves the link out of the confirmation line, so the day and time still show', () => {
    const [plan] = planRuleRequest(parseRequests('zoom call https://zoom.us/j/1 thursday 2pm', now, tz)[0], snap, true);
    expect(plan.summary).toBe('Zoom call Thu 2–3pm');
  });

  it('never reads a date or time out of a link', () => {
    const link = 'https://Zoom.us/j/9?pwd=Tmrw.TN2';
    expect(added(`zoom ${link} thursday 2pm`)).toEqual(['Zoom', link]);
    expect(added(`zoom at ${link}. thursday 2pm`)).toEqual(['Zoom', link]);
    expect(added(`${link} thursday 2pm`)).toEqual([link, null]);
  });

  it('keeps the link in the title when there is already a place, or nothing else', () => {
    const link = 'https://zoom.us/j/1';
    expect(added(`study group ${link} thursday 2pm in snell`)).toEqual([`Study group ${link}`, 'snell']);
    expect(takeLink(link)).toBeNull();
  });

  it('learns from past events under the tidy title', () => {
    const past = [{ title: 'Dentist', starts_at: '2027-01-05T20:00:00Z', duration_minutes: 30, location: 'Fenway', color: null }];
    expect(added('remind me about dentist thursday', { ...snap, past })).toEqual(['Dentist', 'Fenway']);
  });

  it('tidies what Gemini read too', () => {
    const [plan] = resolveAction({ op: 'add_event', said: 'put dentist on my calendar thursday', title: 'Put dentist on my calendar', date: '2027-01-14' }, snap, 'put dentist on my calendar thursday');
    expect(plan.title).toBe('Dentist');
  });

  it('leaves a title Gemini already cleaned, even when the sentence was shouted', () => {
    expect(tidyTitle('Math Study Group', 'MATH STUDY GROUP FRIDAY')).toBe('Math Study Group');
  });

  it('never renames an item that is added again by moving it', () => {
    const events = [{ id: 'e1', title: 'Remind me to water plants', starts_at: '2027-01-05T20:00:00Z', duration_minutes: 60, location: null, color: null, notes: null, repeat: 'once', weekdays: [], repeat_until: null, is_completed: true, ref: 'E1', source: 'quick_add', is_edited: false }];
    const [plan] = resolveAction({ op: 'move', target: { type: 'event', ids: ['e1'] }, toDate: '2027-01-15' }, { ...snap, events }, 'do that again friday');
    expect(plan.title).toBe('Remind me to water plants');
  });
});
