import { describe, expect, it } from 'vitest';
import { isQuestion } from './question.js';

describe('isQuestion', () => {
  it.each([
    'what do i have tomorrow', 'What do I have tomorrow?', 'what do I have tmrw 😅', 'hey what do i have on friday', 'what’s on friday', "what's on friday?",
    'whats on my calendar this week', 'whats my schedule thursday', 'whats my schedule look like thursday', 'what does my week look like', 'hows my weekend looking',
    'whats my friday look like', 'what does friday look like', 'how is my day looking', 'whats tomorrow look like', 'whats going on this weekend',
    'whats happening tonight', 'anything saturday?', 'anything on saturday', 'what am i doing this weekend', 'what do i have going on next week',
    'do i have anything tmrw night', 'do i have anything between 2 and 4 thursday', 'do i have plans friday night', 'do i have anything', 'what did i have yesterday',
    'what do i have on jan 14', 'what do i have the 14th', 'whats next week', 'can you tell me what i have tomorrow', 'show me my schedule for friday',
    'remind me what i have tomorrow', 'do i have class monday', 'what classes do i have tomorrow', 'is there school monday?', 'when is my first class tomorrow',
    'whats next', "what's next?", 'what do i have next', 'whats my next class', 'when is my next exam', 'whats due this week', 'what is due tomorrow?',
    'anything due friday', 'do i have anything due tomorrow', 'what homework do i have', 'what homework do i have for physics', 'whats due in diff eq this week',
    'do i have any homework tonight', 'do i have any exams this week', 'any homework due monday?', 'what do i have to turn in friday', 'when is my dentist',
    'whens the diff eq midterm', 'when’s my dentist appointment?', 'what time is physics tomorrow', 'what time does physics start tomorrow', 'when do i have physics',
    'when is hw 4 due', 'can you tell me when my dentist is', 'when is club soccer on thursday', 'when is game night', 'where is my ood class', 'what room is physics in',
    'do i have physics tomorrow', 'do i have a dentist appointment friday?', 'is physics canceled tomorrow?', 'is there a club meeting tonight', 'is my dentist tomorrow?',
    'is my essay done', 'how many hours til my exam', 'what time is my class tomorrow', 'where is my class', 'free tomorrow?', 'am i free friday at 3',
    'Am I free Friday at 3pm?', 'am i free tomorrow', 'am i busy tonight', 'am i free for lunch friday', 'am i free for lunch with sam on friday at noon',
    'when am i free friday', 'is friday at 3 free?', 'tell me if im free friday', 'what should i wear friday', 'who is coming to dinner friday?',
    'how many credits do i have', 'why is physics so hard?', 'did i finish my essay', 'did i finish my essay?', 'should i go to the gym at 5?',
    'when should i study for the midterm', 'what do i have tomorrow and add gym at 5', 'is it going to rain friday?', 'what day is it', 'whats the weather',
    'do i have to turn in the essay friday', 'my schedule friday', 'will i be free friday at 2', 'would i be free thursday at 9pm', 'which class is at 8 thursday', 'do i need to be anywhere tomorrow at 3',
    'any exams before february', 'any exams by the end of january', 'any events next weekend', 'class tomorrow?', 'exam next week?', 'hw due friday?', 'schedule for friday', 'what about friday', 'friday?', 'got class tomorrow?', 'anything i need to do tomorrow', 'anything for physics tomorrow', 'what time physics tomorrow', 'show my classes friday', 'is yoga canceled', 'is physics canceled', 'is hw 4 done', 'is my dentist friday', 'is physics tomorrow',
    'does physics meet tomorrow', 'am i free all day friday', 'how busy am i friday', 'hows friday', 'was i free friday', 'anything due by thursday',
    'what do i have in march', 'do i have dentist friday at 3', 'is my dentist friday at 3', 'is physics moved to thursday 3pm', 'where do i have to be at 3',
    'can i skip physics tomorrow',
  ])('hears a question in “%s”', (text) => {
    expect(isQuestion(text)).toBe(true);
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
    'when my class ends friday get coffee with sam', 'when my shift ends at 5 go to the gym', 'remind me when my class ends friday to call mom',
    'did i mention dentist friday 3pm', 'where is my mind concert friday 8pm', 'should i stay or should i go trivia fri 8pm', 'what is the future of ai panel thursday',
    'when class is over tomorrow go to office hours', 'remind me when my essay is due friday', 'remind me what time my flight leaves friday',
    'whats next career panel thursday 5pm', 'why do we sleep book club thursday', 'Is This Thing On? sat 9pm', 'who are you concert friday 8pm?',
    'schedule for friday lunch with sam', 'im busy friday 3-5', 'my class friday at 6pm', 'my lecture thursday 5pm', 'my school friday 6pm', 'dinner with sam friday 7pm?', 'class dinner friday?', 'any plans friday? dinner with mom 6pm', 'exam friday', 'what do i have to lose rally sat 1pm',
  ])('leaves “%s” to be added or changed', (text) => {
    expect(isQuestion(text)).toBe(false);
  });
});
