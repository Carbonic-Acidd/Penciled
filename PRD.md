# Penciled: what it's for

Penciled is a calendar for students that understands school, keeps track of what's done, and takes almost no effort to add to. It's used every day on an iPhone and a laptop.

This file says what the app is trying to do. How it does it is up to whoever builds it: the code and tests describe how things work today, and none of that is fixed if a better idea comes along.

## Who it's for

A student who opens it many times a day, mostly from the iPhone Home Screen, and on a laptop at a desk. Friends can sign up too. Everyone has their own account, and nothing is shared between accounts.

## What makes it different

- **Adding takes one sentence, without opening the app.** "Generate club meeting on Wednesday 7pm for one hour in Curry" becomes an event, from the iPhone Action button, the laptop, or the app itself. The app fills in what it can from the student's own past events. One sentence can also cancel, un-cancel, move or change things, many at once ("snow day tmrw", "push my dentist thing to thursday"), as typed, slang, typos and dictation slips included. The confirmation is one short line that names what changed and when ("Added Dance practice Mon, Tue, Wed 6–7pm"). Undo takes it all back, or, when the sentence touched several days, one day at a time.
- **School is built in.** Semesters, classes, weekly meeting times, coursework, syllabi, office hours and Canvas are real things in the app, not colored blocks set up by hand. A new semester should be on the calendar after one review pass.
- **A class moves as a whole.** When a class moves to a new time, the quizzes and exams that take its meetings' place and its done marks move with it. A weekday split out into its own row at a new time counts as the same meeting moved. An exam or quiz held outside class stays where it is.
- **Done matters.** Everything can be marked done, and done items fade so what's left is what still needs attention.
- **You can see where you are in the day.** A yellow highlighter marks what's on now, or the gap between things, with no clock time beside it. It shows in week and day on phone and laptop, and in the list under the phone's month, never in a month calendar. It never counts down to the next thing. The same highlighter marks the letters that matched in Find. Above the month and week, a small calendar leaf by the title shows today's weekday and date. In any other month or week the leaf shows today's month and date instead, and a tap on it goes back to today.
- **Find is one list.** Lines from the scratch pad mix in with classes, coursework and events, marked by an icon in their tab's color, with no heading of their own. They come after what's coming up and before what's past.
- **The calendar is the app.** It opens to the month, and everything else is one tap away.

## Principles

1. **Minimal by default.** Show only what was filled in, and add nothing a student wouldn't use every week. A short screen on a phone beats a complete one.
2. **Capture first.** When a sentence is unclear, make the best guess and make it easy to undo, rather than asking questions.
3. **Nothing imported lands unreviewed.** Canvas and syllabus items wait in the Inbox until the student approves them, because the calendar has to be one they trust. Each one is swiped: right approves, left rejects, with no buttons on the card until it's being edited. Quick adds land right away, with Undo. A quick add deletes something only when it says "delete" or "remove"; any other word ("cancel", "finished", "get rid of") marks it done.
4. **Done is visible.** Done items stay on the calendar, faded, and drop out of the subscription feed. Marking works with no connection and looks the same as with one: nothing on the item says it hasn't saved yet.
5. **Predictable over clever.** Guesses come from the student's own history and show in the confirmation, so a wrong one is easy to spot. A weekday means the next one coming, unless the sentence looks back ("last Monday", "I had lunch Monday").
6. **Pencil on paper.** The look comes from the hand-drawn logo: cream paper, charcoal ink, one pencil yellow.

## Hard limits

- **$0 to run.** Everything stays on free plans (Vercel, Supabase, Gemini). A feature that needs a paid tier needs a different design.
- **A web app, installed to the Home Screen.** No App Store. It has to work in a laptop browser and as an iPhone Home Screen app, the only place iOS allows push.
- **Each account sees only its own data.** A student seeing someone else's calendar is the worst bug this app can have.
- **Canvas connects through the Calendar Feed link,** not a token: Northeastern's Canvas tokens expire every 30 days, and the feed link works at any school. The feed has no submission status, so work is marked done in the app.

## Directions worth exploring

Ideas, not plans or a spec.

- **Share Time:** a link where others request a time from set availability; each request is approved before it lands as an event.
- **Questions:** "What do I have tomorrow?"
- **Reminders** before events and deadlines.
