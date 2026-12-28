import { describe, expect, it } from 'vitest';
import { isQuestion, readQuestion } from './question.js';

const agenda = (when = '', more = {}) => ({ kind: 'agenda', when, about: '', classesOnly: false, ...more });
const due = (when = '', more = {}) => ({ kind: 'due', when, about: '', work: '', ...more });
const when = (about: string, day = '', more = {}) => ({ kind: 'when', about, when: day, asks: 'when', ...more });

describe('readQuestion', () => {
  it.each<[string, object]>([
    ['what do i have tomorrow', agenda('tomorrow')],
    ['What do I have tomorrow?', agenda('tomorrow')],
    ['what do I have tmrw 😅', agenda('tmrw')],
    ['hey what do i have on friday', agenda('friday')],
    ['what’s on friday', agenda('friday')],
    ["what's on friday?", agenda('friday')],
    ['whats on my calendar this week', agenda('this week')],
    ['whats my schedule thursday', agenda('thursday')],
    ['whats my schedule look like thursday', agenda('thursday')],
    ['what does my week look like', agenda('this week')],
    ['hows my weekend looking', agenda('this weekend')],
    ['whats my friday look like', agenda('friday')],
    ['what does friday look like', agenda('friday')],
    ['how is my day looking', agenda()],
    ['whats tomorrow look like', agenda('tomorrow')],
    ['whats going on this weekend', agenda('this weekend')],
    ['whats happening tonight', agenda('tonight')],
    ['anything saturday?', agenda('saturday')],
    ['anything on saturday', agenda('saturday')],
    ['what am i doing this weekend', agenda('this weekend')],
    ['what do i have going on next week', agenda('next week')],
    ['do i have anything tmrw night', agenda('tmrw night')],
    ['do i have anything between 2 and 4 thursday', agenda('between 2 and 4 thursday')],
    ['do i have plans friday night', agenda('friday night')],
    ['do i have anything', agenda()],
    ['what did i have yesterday', agenda('yesterday', { past: true })],
    ['what do i have on jan 14', agenda('jan 14')],
    ['what do i have the 14th', agenda('the 14th')],
    ['whats next week', agenda('next week')],
    ['can you tell me what i have tomorrow', agenda('tomorrow')],
    ['show me my schedule for friday', agenda('for friday')],
    ['remind me what i have tomorrow', agenda('tomorrow')],
    ['my schedule friday', agenda('friday')],
    ['do i have class monday', agenda('monday', { classesOnly: true })],
    ['what classes do i have tomorrow', agenda('tomorrow', { classesOnly: true })],
    ['is there school monday?', agenda('monday', { classesOnly: true })],
    ['when is my first class tomorrow', agenda('tomorrow', { classesOnly: true })],
    ['whats next', { kind: 'next', thing: '' }],
    ["what's next?", { kind: 'next', thing: '' }],
    ['what do i have next', { kind: 'next', thing: '' }],
    ['whats my next class', { kind: 'next', thing: 'class' }],
    ['when is my next exam', { kind: 'next', thing: 'exam' }],
    ['whats due this week', due('this week')],
    ['what is due tomorrow?', due('tomorrow')],
    ['anything due friday', due('friday')],
    ['do i have anything due tomorrow', due('tomorrow')],
    ['what homework do i have', due('', { work: 'homework' })],
    ['what homework do i have for physics', due('', { work: 'homework', about: 'physics' })],
    ['whats due in diff eq this week', due('this week', { about: 'diff eq' })],
    ['do i have any homework tonight', due('tonight', { work: 'homework' })],
    ['do i have any exams this week', due('this week', { work: 'exams' })],
    ['any homework due monday?', due('monday', { work: 'homework' })],
    ['what do i have to turn in friday', due('friday')],
    ['when is my dentist', when('dentist')],
    ['whens the diff eq midterm', when('diff eq midterm')],
    ['when’s my dentist appointment?', when('dentist appointment')],
    ['what time is physics tomorrow', when('physics', 'tomorrow')],
    ['what time does physics start tomorrow', when('physics', 'tomorrow')],
    ['when do i have physics', when('physics')],
    ['when is hw 4 due', when('hw 4')],
    ['can you tell me when my dentist is', when('dentist')],
    ['when is club soccer on thursday', when('club soccer', 'on thursday')],
    ['when is game night', when('game night')],
    ['where is my ood class', when('ood class', '', { asks: 'where' })],
    ['what room is physics in', when('physics', '', { asks: 'where' })],
    ['do i have physics tomorrow', when('physics', 'tomorrow', { asks: 'whether' })],
    ['do i have a dentist appointment friday?', when('dentist appointment', 'friday', { asks: 'whether' })],
    ['is physics canceled tomorrow?', when('physics', 'tomorrow', { asks: 'whether' })],
    ['is there a club meeting tonight', when('club meeting', 'tonight', { asks: 'whether' })],
    ['is my dentist tomorrow?', when('dentist', 'tomorrow', { asks: 'whether' })],
    ['is my essay done', when('essay', '', { asks: 'whether' })],
    ['how many hours til my exam', when('exam')],
    ['what time is my class tomorrow', agenda('tomorrow', { classesOnly: true })],
    ['where is my class', { kind: 'next', thing: 'class' }],
    ['free tomorrow?', { kind: 'free', when: 'tomorrow' }],
    ['am i free friday at 3', { kind: 'free', when: 'friday at 3' }],
    ['Am I free Friday at 3pm?', { kind: 'free', when: 'friday at 3pm' }],
    ['am i free tomorrow', { kind: 'free', when: 'tomorrow' }],
    ['am i busy tonight', { kind: 'free', when: 'tonight' }],
    ['am i free for lunch friday', { kind: 'free', when: 'friday' }],
    ['am i free for lunch with sam on friday at noon', { kind: 'free', when: 'on friday at noon' }],
    ['when am i free friday', { kind: 'free', when: 'friday' }],
    ['is friday at 3 free?', { kind: 'free', when: 'friday at 3' }],
    ['tell me if im free friday', { kind: 'free', when: 'friday' }],
  ])('%s', (text, expected) => {
    expect(readQuestion(text)).toMatchObject(expected);
    expect(isQuestion(text)).toBe(true);
  });

  it.each([
    'what should i wear friday', 'who is coming to dinner friday?', 'how many credits do i have', 'why is physics so hard?',
    'did i finish my essay', 'did i finish my essay?', 'should i go to the gym at 5?', 'when should i study for the midterm',
    'what do i have tomorrow and add gym at 5', 'is it going to rain friday?', 'what day is it', 'whats the weather', 'do i have to turn in the essay friday',
  ])('knows it can’t work out “%s”', (text) => {
    expect(readQuestion(text)).toEqual({ kind: 'other' });
  });

  it.each([
    'What’s Up concert friday 8pm', "what's up concert friday 8pm", 'When Harry Met Sally sat 7pm', 'when harry met sally sat 7pm', 'Who concert saturday 8pm',
    'who concert saturday 8pm', 'How to Train Your Dragon fri 6pm', 'how to train your dragon fri 6pm', 'is this a cult club meeting mon 7pm',
    'Is This a Cult club meeting mon 7pm', 'What Is Love party', 'what is love party sat 9pm', 'Do Ho Suh exhibit sat 2pm', 'Am I Next club friday 5pm',
    'am i next club friday 5pm', 'Where’s Waldo sat 2pm', 'where is waldo party sat 8pm', 'Anything Goes sat 8pm', 'anything goes sat 8pm',
    'What We Do in the Shadows watch party fri 9pm', 'What If book club mon 7pm', 'Is God Is play fri 8pm', 'Do the Right Thing screening thu 7pm',
    'can you add lunch friday noon?', 'can you cancel my dentist?', 'can you push my dentist to thursday?', 'could you put gym at 5 tomorrow?',
    'add what do i have tomorrow', 'what is the constitution talk thu 7pm', 'free tomorrow', 'lunch with sam friday?', 'lunch friday noon?', 'can we do lunch friday?', 'how about lunch friday noon?',
    'dentist tomorrow 3pm', 'i have a dentist appointment friday 2pm', 'do my laundry friday 5pm', 'did my statics homework', 'cancel physics tomorrow',
    'homework due friday', 'no class tomorrow', 'schedule lunch friday noon', 'schedule review friday 3pm', 'free friday lunch at noon', 'free yoga sat 10am',
    'busy bees meeting mon 6pm', 'any given sunday watch party sun 3pm', 'next step dance fri 6pm', 'meeting with dr who fri 3pm', 'got lunch with sam friday noon',
    'have lunch with sam friday noon', 'have class dinner fri 6pm', 'work friday 9 to 5', 'have work friday 9am', 'got work saturday 10am', 'class dinner friday 6pm',
  ])('leaves “%s” to be added or changed', (text) => {
    expect(readQuestion(text)).toBeNull();
  });

  it('is unsure about a place name with no “my” or question mark, so an event called that can still be added', () => {
    expect(readQuestion('where’s waldo saturday')).toMatchObject({ kind: 'when', isCertain: false });
    expect(isQuestion('where’s waldo saturday')).toBe(false);
  });
});
