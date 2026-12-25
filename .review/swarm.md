# Phase 4 swarm (2026-12-24)

Five Opus personas drove the local app at `3ba6652`, on three separate local stacks. The lead reran the scripts for the bugs below and saw each one happen. "Older" means the same code is on main; that comes from reading it, not from running main.

## Confirmed and fixed

| # | Severity | Bug | Found by | Origin | Fixed in |
|---|---|---|---|---|---|
| S1 | critical | A quick add still in flight at sign-out, then dropped, is queued for the next user and becomes their event | chaos | older | bfe837c, e4265da |
| S2 | high | Clearing or half-typing a date or time in the event form blanks the whole app | chaos, keyboard | older | 891d1df |
| S3 | high | Typing a date in the Inbox editor saves a wrong one (1907 for 2027) | importer, keyboard | older | a6985b9, 25cab9b |
| S4 | high | Replacing a syllabus with an unreadable PDF deletes the good one | importer | this branch (F33) | 027c4ea |
| S5 | high | "Don't import" for a Canvas course is undone by the next sync | importer | older | 6e3571d |
| S6 | high | A save that lands late closes a different form and drops its text | phone, chaos | older | 0b6ebc6 |
| S7 | high | A failed quick add overwrites the sentence being typed next | phone | older | 337c57e |
| S8 | high | A slow quick add pulls you off the page you moved to | phone | older | 5c875f0 |
| S9 | high | The scratch pad loses text on a failed save at close, or on Back within 0.6s | phone | older | 27e84c0 |
| S10 | high | Two tabs saving one class double its weekly meetings | chaos | older | 88d0f1a |
| S11 | medium | Saving again after a lost answer duplicates the event or coursework | phone, chaos | older | 43834ed |
| S12 | medium | Retrying a quick add after a 5xx whose write went through duplicates it | phone | older | e9ff99e |
| S13 | medium | Undo on a waiting add doesn't stop one already sent | phone | older | c0b678c |
| S14 | medium | "Approve all" hides a failed approve and still rejects the duplicates | importer | older | 33e7f1b |
| S15 | medium | The last user's Inbox count and notice show to the next user | chaos | older | c84caf7 |
| S16 | medium | Saving an item deleted in another tab looks like it worked | chaos | older | dcd3004 |
| S17 | medium | A done overnight event shows as not done on its second day | planner | older | b41d96e |
| S18 | medium | The .ics feed adds a day to weekly events that start at midnight | planner | older | 9dd6fba |
| S19 | medium | A Due soon item opens only once | keyboard | older | 6bf7679 |
| S20 | medium | Enter in the color picker saves the whole event | keyboard | older | e1d0989 |
| S21 | low | Double-clicking Add makes two semesters; names of only spaces are saved | chaos | older | bf38a3f, 07ee357 |
| S22 | low | Approving an item already decided in another tab says nothing | importer | older | 4803899, 2e2b744 |
| S23 | low | A blank Inbox title shows a raw validation error; the toast names the old title | importer | older | bbdcc6f |
| S24 | low | N opens the add sheet over an open popup | keyboard | older | 6418035 |
| S25 | low | Focus jumps to the page heading after "+ Office hours" and the color wheel | keyboard | older | 5f2d7c1 |

## Confirmed, left for the user

- **Signing out on one device ends the session on all of them.** The other device still looks signed in, but quick add answers "Invalid session" (`src/lib/sign-out.ts` passes no scope, so Supabase signs out everywhere). Signing out only this device is a one-word change, but it gives up signing a lost phone out from the laptop.
- **After the profile timezone changes, a weekly event can land a day off.** It is stored as a UTC start plus weekdays, so the weekdays don't move with it (`shared/recurrence.ts`). The project rule says weekly times are stored as local wall time; doing that for events needs a schema change.
- **An in-class quiz stays at the old time when its class moves.** Nothing stores the link, which may be on purpose (`shared/replace-class.ts`).
- **Moving one weekday to a new row loses its done marks.** The new row could equally be a new meeting.
- **A replacement syllabus that moves an exam adds a second exam** instead of offering a change.
- **Double-tapping Undo also taps what is underneath.** The undo itself is right.
- **Reloading before a quick add reaches the server loses the sentence.**
- **Quick add by rules (no Gemini):** "Feb 29 2027 at 3pm" lands on today, and "from 5pm to 3pm" makes a 22-hour event.
- **Two tabs editing one event:** the later save replaces every field.
- **Small texts and limits:** clearing a time or every day in the Inbox office-hours editor still shows a raw validation message; a "Checked Canvas" announcement could still reach the next user's screen reader if a check finishes after sign-out (read, not reproduced); "Add semester" can still duplicate if its answer is lost and it is pressed again.

## Changes to know about

- Five existing test lines changed: the `UNTIL` strings in `server/ics/build-ics.test.ts` pinned the exact end time behind S18. They are now one second earlier and just as strict. No other existing assertion changed for these fixes.
- New migration `20261225005958_canvas_course_skip.sql` (S5) adds `canvas_courses.is_skipped`, with a tested down migration. "Don't import" choices made before it ships can't be told from undecided courses, so they have to be made once more.
- The scratch pad's "Close it anyway and lose the changes?" question is gone, because closing no longer loses the text. Unsaved text is kept in memory only, so a reload still loses it.
- Undo of a waiting add gives up after 2 minutes if the server crashed mid-add, and an explicit sign-out before reconnecting drops the undo.
