# Penciled — Product Requirements (v1)

_Last updated: 2026-12-15 · Owner: Ethan Torres_

## Overview

Penciled is a minimal calendar for students that understands school, tracks what is done, and takes almost no effort to add to. It is a rebuild of the current Base44 app as a web app Ethan owns end to end, used daily on phone and laptop. "Penciled" is a working name; the name and logo will be chosen before any design work.

Three things set it apart from Google Calendar, Notion and similar tools:

- **Capture without opening the app.** A spoken or typed sentence ("Club meeting Wednesday 7pm for an hour in Curry") becomes an event, from the iPhone action button, the laptop, or anywhere else.
- **School is built in.** Semesters, classes, weekly meeting patterns, syllabi, office hours and Canvas assignments are real objects, not colored blocks set up by hand.
- **Done-ness matters.** Everything can be completed, and completed items fade so what is left is what still needs attention.

## Goals and non-goals

**Goals**

- One place for classes, coursework and personal events, readable at a glance in month, week and day views.
- At the start of a semester, connect Canvas and upload syllabi, and have the whole semester built after one review pass.
- Add an event by voice in a few seconds without opening the app.
- Keep the calendar honest: completing work in the app shows on the calendar and in the subscription feed.
- Feed the schedule into other calendar apps through a subscription link.
- Stay minimal: no feature ships unless it is used weekly.
- Cost $0 to run.

**Non-goals**

- Team collaboration or shared calendars between users.
- Replacing a full task manager or note-taking app.
- App Store distribution; this is an installable web app (PWA).

## Users and usage

The primary user is Ethan, a Northeastern student who uses the app every day on an iPhone and a laptop. A few friends may also sign up; each gets a separate account with their own data and nothing shared between accounts.

Typical moments of use:

- **In a meeting or on the go:** an event comes up, and Ethan adds it by voice or a quick sentence in seconds.
- **Start of semester:** Ethan connects Canvas, adds classes and uploads syllabi, then approves everything in one review session.
- **During the semester:** new or changed Canvas assignments land in a review list to approve.
- **Daily check:** open the month view, see what is coming, tap an item to view it or mark it done.
- **Elsewhere:** the schedule appears in Apple or Google Calendar through the subscription link.

## Product principles

1. **Minimal by default.** Show only what was filled in. An empty field never appears in a popup or page.
2. **Capture first.** Adding something should take one sentence, and the app fills in what it can from past events.
3. **Nothing lands unreviewed.** Imports from Canvas and syllabi go to a review list before reaching the calendar. Quick adds land immediately, with an undo.
4. **Done is visible.** Completed items stay on the calendar, faded, and drop out of the subscription feed.
5. **Predictable over clever.** Smart defaults come from the user's own history, shown in the confirmation, so a wrong guess is easy to spot.

## v1 features

v1 has these item types: **classes**, **coursework** (assignments, quizzes, exams, projects), and **events**.

### Calendar views

- Month view is the home screen, large and readable; week and day views are one tap away.
- Navigate by swiping or arrows, and jump back to today.
- Visibility toggles by type: classes, assignments, quizzes, exams, projects, events.
- Completed items stay visible but faded.

### Event popup

- Tapping any item opens a clean popup with only the fields that were filled in.
- Every popup has **Complete** (and undo) and **Edit**.
- A class popup also has **Open class**, which goes to that class's page. Completing a class marks only that day's meeting.
- A coursework popup links to its class and, for Canvas items, to the item in Canvas.

### Classes

- A Classes page lists all current classes; each class has its own page.
- A class has a name, teacher, location, date range (first to last meeting), one or more weekly meeting patterns (for example Wed and Thu, 2:00–3:00pm), and a color used everywhere it appears.
- A class page shows upcoming assignments, quizzes, exams and projects; the syllabus file; office hours; and teacher contact details if entered.

### Coursework

- Assignments, quizzes, exams and projects belong to a class and take its color.
- Each has a title, due date and time (or exam date and time), and optional details.
- Each can be completed; projects also show a progress measure.
- Most coursework arrives from Canvas or a syllabus; it can also be added by hand or by quick add.

### Events

- One type for everything that is not a class or coursework, including meetings.
- Fields: name, date, start time, duration, color, and optional details.
- Repeat options: once, weekly on chosen days (several times a week allowed), or spanning several days.
- Details come from a short list of optional fields; only filled ones appear later. Location is free text, as specific as wanted.

### Saved colors

- Pick any one-off color, or save a custom color with a name (for example "Parties" = purple).
- Saved colors appear first in every color picker.

### Quick add (voice and text)

- One sentence creates an item: "Generate club meeting on Wednesday 7pm for one hour in Curry."
- Works from the iPhone action button without opening the app (via an iOS Shortcut), from a quick-add bar in the app, and from the laptop.
- When the sentence is ambiguous, the app makes its best guess; it does not ask follow-up questions.
- **Learned defaults:** missing details (location, duration, and the usual time if consistent) are filled from past events with a similar name, such as "Barkada practice".
- A confirmation notification shows exactly what was added and what was filled in, with a tap to undo.
- v1 only adds. Editing or asking questions by voice comes later.

### Canvas sync

- Connects through the user's Canvas Calendar Feed link (Canvas → Calendar → Calendar Feed). No token is needed and the link doesn't expire.
- Imports every assignment with a due date from the feed. Exams, quizzes and assignments are told apart by name.
- Checks for changes once a day and when the app is opened (if the last check was not recent), in the background without slowing the app; there is also a "Sync now" button.
- Each check compares Canvas's current list to what is stored; only new or changed items are processed.
- New or changed items go to the review list, never straight to the calendar.
- The feed doesn't report submissions, so work is marked done in the app.
- Each Canvas course is matched once to a class so imported items get the right color.

### Syllabus reading

- Uploading a syllabus to a class page stores the file and reads it for exam dates, office hours and teacher contact details.
- Everything found goes to the review list for confirmation.
- When a syllabus lists several sections, a new class asks which section is yours and keeps only its meeting times, exam dates and due dates.

### Review list

- One inbox for everything waiting for approval: Canvas imports and changes, and syllabus extractions.
- Approve or reject one at a time or all at once, and edit before approving.
- Built for a large first pass at the start of a semester, then a few items at a time.

### Notifications

- Sent for quick-add confirmations (with undo) and for new items waiting in the review list.
- Reminders before events or deadlines are not in v1.
- On iPhone, notifications need the app added to the Home Screen and turned on once.

### Calendar subscription link

- A private link that Apple Calendar, Google Calendar and others can subscribe to.
- It includes classes, coursework and events, and leaves out completed items (a completed class is left out only for that date).
- The link can be reset if it leaks.

### Scratch pad

- One running note for anything to remember, opened by a subtle button as a small popup.
- Saves automatically.

### Semester archive

- A semester moves to the archive when the user archives it (not automatically when it ends). It can also be deleted, with its classes and coursework, after a double confirmation.
- Archived semesters stay viewable but leave the main pages uncluttered.
- Any semester, current or archived, can be opened to see its classes and edit its name and dates, or to archive or unarchive it.

### Accounts

- Anyone can create an account; each person signs in to their own account with separate data.
- Each account connects its own Canvas and gets its own subscription link and quick-add shortcut.

## Key flows

### Semester setup

1. Create the semester and add each class: name, teacher, location, dates, weekly pattern, color.
2. Paste the Canvas Calendar Feed link once and match each Canvas course to a class.
3. Upload each syllabus to its class page.
4. Open the review list: all Canvas assignments, quizzes and exams, plus syllabus exam dates and office hours.
5. Approve in bulk, fix anything wrong, reject duplicates.
6. The semester is on the calendar and in the subscription feed.

### Quick add on the go

1. Hold the iPhone action button.
2. Say "Generate club meeting on Wednesday 7pm for one hour in Curry."
3. The event is created in a few seconds; the app stays closed.
4. A notification reads "Added: Club meeting · Wed 7–8pm · Curry"; tapping it opens the event with Undo.

### Daily use

1. Open the app to the month view; any new Canvas changes arrive in the review list in the background.
2. Tap an item to see its details; mark it complete or edit it.
3. Switch to week or day view for detail; toggle types on or off.
4. Jot anything in the scratch pad.

## Out of scope and later

**Later (likely next):**

- **Share Time:** a booking link where others request a time from set availability. Each request needs approval, then lands as an event. No confirmation emails.
- **Voice edits and questions:** "Move my soccer game to 8", "What do I have tomorrow?"
- **Reminders** before events and deadlines.
- **A second AI provider** for speed or cost, alongside the first.

**Not planned:**

- Reflection and the monthly to-do list from the current app (replaced by the scratch pad).
- Days off and holiday handling for classes.
- Busy-day hints in month view.
- Pulling in outside calendars (club, academic, friends).
- Sharing or collaboration between accounts.

## Constraints

- **$0 to run:** every service stays on a free plan; the design avoids features that would need paid tiers.
- **Installable web app:** works in a phone and laptop browser and installs to the iPhone Home Screen; no App Store.
- **One AI provider in v1:** Gemini, for both quick add and syllabus reading. Its free tier may use submitted text to improve Google's products.
- **Canvas access:** through each user's Canvas Calendar Feed link, which works at any school and doesn't expire, but carries no submission status. (Personal access tokens at Northeastern expire every 30 days.)
- **Small scale:** built for one main user and a handful of friends.

## Open questions

- [ ] Name and logo.
- [x] Does Northeastern Canvas show a "+ New Access Token" button under Account → Settings? Yes, but tokens expire every 30 days, so Canvas uses the Calendar Feed link instead.
- [x] Should due-time items (assignments, quizzes) look different from time blocks? Yes: they show as small markers.
- [x] Which optional detail fields come preset for events? Location, notes, link.
- [x] How is project progress measured? A percentage.
- [x] Can a class have more than one weekly pattern? Yes, each with its own days, times and location.
- [x] Do office hours appear on the calendar? No, only on the class page.
- [x] When Canvas and a syllabus list the same exam, which one wins? Canvas; the syllabus copy is tagged "likely duplicate" with Reject pre-selected.