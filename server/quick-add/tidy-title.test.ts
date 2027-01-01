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
    ['DENTIST THURSDAY 3PM!!!', 'DENTIST'],
    ['NAACP MEETING THURSDAY 6PM', 'NAACP MEETING'],
    ['add a cappella friday 7pm', 'A cappella'],
    ['please add a la carte lunch friday', 'A la carte lunch'],
    ['add a plus tutoring friday 3pm', 'A plus tutoring'],
    ['add a chorus line auditions friday', 'A chorus line auditions'],
    ['put laundry on my calendar friday', 'Laundry'],
    ['log on pls friday', 'Log on'],
    ['please put a haircut friday', 'Haircut'],
    ['remind me to put a tip jar out friday', 'Put a tip jar out'],
    ['i have to drop a course friday', 'Drop a course'],
    ['schedule an advising meeting friday', 'Advising meeting'],
    ['dentist thursday thanks!!', 'Dentist'],
    ['please call the bursar friday', 'Call the bursar'],
    ['remind me to add oil friday', 'Add oil'],
    ['remind me to schedule the oil change friday', 'Schedule the oil change'],
    ['i need to add a class friday', 'Add a class'],
    ["don't forget to add gym to my calendar friday", 'Gym'],
    ['tell mom lol friday', 'Tell mom'],
    ['pls add a la mode social friday', 'A la mode social'],
    ['please put on sunscreen saturday', 'Put on sunscreen'],
    ['can you put a haircut friday at 2', 'Haircut'],
    ['hey, dentist thursday', 'Dentist'],
    ['hey can you add dentist thursday', 'Dentist'],
    ['put dentist on my calendar for thursday thanks', 'Dentist'],
    ['add dentist to my calendar friday please', 'Dentist'],
    ['dentist thursday 3pm 😬', 'Dentist 😬'],
    ['iPhone repair friday at 1pm', 'iPhone repair'],
    ['dentist thursday 3pm ty', 'Dentist'],
    ["don't forget to pick up ty friday at 5", 'Pick up ty'],
    ['call ty thursday 3pm', 'Call ty'],
    ['put A Quiet Place screening on my calendar friday 8pm', 'A Quiet Place screening'],
    ['add a CS study session friday 2pm', 'A CS study session'],
    ["i'm going to Boston friday", "I'm going to Boston"],
    ["i've got to renew my passport friday", 'Renew my passport'],
    ["check what's on my calendar friday", "Check what's on my calendar"],
    ['add/drop deadline friday', 'Add/drop deadline'],
  ])('"%s" is "%s"', (text, title) => {
    expect(added(text)).toEqual([title, null]);
  });

  it.each([
    'put gas in the car friday 5pm', 'put air in my tires friday', 'put together the poster friday', 'put the trash out tonight',
    'put a hold on the book friday', 'put in my two weeks friday', 'add a B session friday', 'add an A+ study group friday',
    'add a Nightmare on Elm Street marathon friday', 'add my la dance class friday', 'add the thank you party friday', 'dentist thursday Thanks',
    'send thank you friday', 'say pls friday', 'rehearsal for Thank You friday', 'review what is on my planner friday', 'sync notes to my calendar app friday',
    '.NET meetup friday', '"Hamilton" screening friday', 'office hours (rm 204) friday', 'pick up package :) friday', 'Put your hands up dance night friday 9pm', 'Talk to my planner friday', 'Life on My Schedule talk friday',
    'Review notes in my planner friday', 'How to Put Stuff on My Calendar workshop friday', 'main() debugging friday 3pm', 'arr[] lab friday',
    'concert by LOL friday', 'dinner with Please friday', 'hey jude singalong friday', 'Hey Arnold watch party friday', 'std::vector review friday',
    'ratio 3 : 1 workshop friday', 'DENTIST FRIDAY THANKS', 'PLEASE PLEASE ME FRIDAY', 'study for Thanks friday',
    'movie night with lol friday', 'Add Drop deadline friday', 'gift for ty friday', 'friday pick up ty', 'There\u2019s Something About Mary friday',
    'a cappella friday', 'my shift friday', 'an inconvenient truth screening friday', 'check what\u2019s on the calendar friday',
    'vote on the schedule change friday', 'intro to the planner app friday', 'Office Hours in person friday', 'Create Your Own Pizza night friday',
    'Schedule A Review friday', 'read "Put Out More Flags" friday', 'please Mr Postman karaoke friday', 'Can You Escape room friday 7pm',
    'Don\u2019t Forget The Lyrics trivia friday', 'I Have Nothing recital friday', 'I Need To Know podcast friday', 'Remind Me of You gig friday',
    'A Midsummer Night\u2019s Dream friday', 'put on a show friday', 'put in hours at lab friday', 'puttputt with sam friday',
    'addiction seminar friday', 'schedules due friday', 'heyday festival friday', 'plz-ask booth friday', 'pleasantville screening friday',
    'i\u2019m going to Maine friday', 'thank you dinner friday', 'write thank you friday', 'Q&A: what to add to my calendar? friday',
    'C: drive cleanup friday', '@home workout friday', '-1 day party friday', 'ask about :) stickers friday',
  ])('titles "%s" as main does', (text) => {
    const [{ rule }] = parseRequests(text, now, tz);
    expect(added(text)?.[0]).toBe(rule.title);
  });

  it.each([
    'Put gas in the car', 'Add drop deadline', 'Put your hands up dance night', 'Schedule planning workshop', 'Review notes in my planner',
    'the () operator talk', 'MATH STUDY GROUP', 'Please Call',
  ])('leaves a title Gemini gave, "%s"', (title) => {
    expect(tidyTitle(title, `${title} friday`)).toBe(title);
  });

  it('still learns from past events saved under the words as heard', () => {
    const past = ['My shift', 'Remind me to water plants'].map((title) => ({ title, starts_at: '2027-01-05T20:00:00Z', duration_minutes: 30, location: 'Fenway', color: null }));
    expect(added('add my shift thursday', { ...snap, past })).toEqual(['Shift', 'Fenway']);
    expect(added('remind me to water plants thursday', { ...snap, past })).toEqual(['Water plants', 'Fenway']);
  });

  it('keeps the brackets that belong to a link and none of its punctuation', () => {
    for (const link of ['https://en.wikipedia.org/wiki/Heat_(1995_film)', 'https://example.com/a[1]']) {
      expect(added(`watch ${link} thursday 2pm`)).toEqual(['Watch', link]);
      expect(added(`watch (${link}) thursday 2pm`)).toEqual(['Watch', link]);
    }
    for (const mark of ['.', ',', '!', '?']) expect(added(`apply https://x.co/j${mark} thursday 2pm`)).toEqual(['Apply', 'https://x.co/j']);
    expect(added('interview (zoom: https://zoom.us/j/999) thursday 2pm')).toEqual(['Interview (zoom: https://zoom.us/j/999)', null]);
    expect(added('game <https://example.com/g> thursday 2pm')).toEqual(['Game', 'https://example.com/g']);
    expect(added('"https://x.co/q" quiz night thursday 2pm')).toEqual(['"https://x.co/q" quiz night', null]);
  });

  it.each([
    'Add Math club', 'Remind Me band concert', 'Please Please Me listening party', 'Thanks for Giving dinner', 'Put option seminar',
    'Schedule planning workshop', "Don't Look Up screening", 'Can You Dig It concert', 'I have a dream speech', 'Dinner with ty',
    'Write thank you notes', 'Say please', 'Give thanks', 'Put away laundry', 'Add drop deadline', 'Hey Jude singalong', 'Put gas in the car',
    'Midterm review (midterm)', 'C++ workshop', 'Q&A', 'Office hours #3', '1:1 with Sam', "what's next?", 'ACM', 'Talk on the calendar reform',
    'Sam’s birthday 🎉🎉', 'iPhone repair', 'A Quiet Place screening', 'GYM with Sam', 'Put it on my calendar', 'I need to be',
  ])('keeps "%s" whole', (title) => {
    expect(tidyTitle(title)).toBe(title);
  });

  it('cuts only stray punctuation', () => {
    expect(tidyTitle(': dentist ()', 'dentist (3pm)')).toBe('Dentist');
    expect(tidyTitle('Gym @')).toBe('Gym');
    expect(tidyTitle('Lunch  with Sam -')).toBe('Lunch with Sam');
    expect(tidyTitle('Party :)')).toBe('Party :)');
  });

  it('is not a place when the sentence only said "my calendar", and loses a thank you', () => {
    expect(tidyPlace('my schedule', 'put it in my schedule')).toBeNull();
    expect(tidyPlace('my planner', 'review notes in my planner')).toBe('my planner');
    expect(tidyPlace('the calendar', 'add it in the calendar')).toBeNull();
    expect(tidyPlace('Cabot thanks', 'cabot thanks')).toBe('Cabot');
    expect(tidyPlace('Snell Library', 'Snell Library')).toBe('Snell Library');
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

  it('never renames an item that is added again by moving it', () => {
    const events = [{ id: 'e1', title: 'Remind me to water plants', starts_at: '2027-01-05T20:00:00Z', duration_minutes: 60, location: null, color: null, notes: null, repeat: 'once', weekdays: [], repeat_until: null, is_completed: true, ref: 'E1', source: 'quick_add', is_edited: false }];
    const [plan] = resolveAction({ op: 'move', target: { type: 'event', ids: ['e1'] }, toDate: '2027-01-15' }, { ...snap, events }, 'do that again friday');
    expect(plan.title).toBe('Remind me to water plants');
  });
});
