<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="src/components/logo-dark.png">
    <img src="src/components/logo.png" alt="Penciled logo" width="96">
  </picture>
</p>

<h1 align="center">Penciled</h1>

<p align="center"><b>The student calendar that fills itself in.</b></p>

<p align="center">
  <a href="https://penciledd.vercel.app"><b>Open the app</b></a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="docs/development.md">Run it locally</a>
</p>

<p align="center">
  <img src="docs/images/month.png" alt="Penciled month view with classes, coursework and events" width="820">
</p>

## What it is

Penciled is a calendar for college students, on phone and laptop. Classes, coursework (assignments, quizzes, exams, projects) and the rest of your life sit together in month, week and day views. It installs to the iPhone Home Screen and still opens offline.

## Why

A semester is scattered: due dates live in Canvas, exam dates in a syllabus PDF, class times in the registrar, and plans in your group chat. A normal calendar makes you copy all of it in by hand, so nobody does, and things get missed.

Penciled fills it in for you:

- **Canvas sync.** Paste your Canvas Calendar Feed link once. Every assignment, quiz and exam comes in under the right class and stays up to date.
- **Syllabus reading.** Upload a syllabus PDF and Penciled pulls out class times, office hours, exams and due dates.
- **Quick add.** Type or say *"lunch with Sam at Tatte Friday 3pm"* or *"diff eq midterm next Thursday"* and it lands on the right day, in the right class. Works from the iPhone Action button too.
- **You stay in charge.** Imports wait in an Inbox for a one-tap approve, so the calendar only holds what you said yes to.

<p align="center">
  <img src="docs/images/inbox.png" alt="Inbox with a syllabus assignment and a Canvas quiz waiting for approval" width="300">
</p>

## How it works

1. **Add your classes:** by hand, or from a syllabus.
2. **Connect Canvas:** paste the Calendar Feed link (Canvas → Calendar → Calendar Feed). It never expires and is stored encrypted.
3. **Approve the Inbox:** new and changed items from Canvas and syllabi wait there. A syllabus exam that Canvas already has is flagged as a likely duplicate.
4. **Stay current:** Penciled checks Canvas once a day and when you open the app. Mark work done from the item (or swipe on phone) and it fades out.
5. **See it anywhere:** subscribe to your private calendar link from Apple or Google Calendar.

A few rules keep it tidy: an exam takes its class's time slot that day, assignments sit at their due time, and a "Due soon" list shows what's next.

**Built with** React (a PWA) on Vercel, Supabase for the database, login and file storage, and Gemini for reading sentences and syllabi, with a rule-based fallback when there's no AI key. Every row is private to its owner, and the whole thing runs on free tiers.

## Contributing

- **[docs/development.md](docs/development.md):** architecture, local setup, tests and production.
- **[PRD.md](PRD.md):** what the app should do.
- **[DECISIONS.md](DECISIONS.md):** why things work the way they do.
- **[CLAUDE.md](CLAUDE.md):** stack, conventions and the PR workflow.
