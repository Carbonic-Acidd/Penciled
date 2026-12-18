# Decisions

Why things work the way they do. Newest at the bottom of each section.

## Setup
- **Supabase config is `supabase/config.jsonc`** (current CLI default, not `config.toml`). Edge runtime and analytics are turned off locally since nothing uses them (Realtime is on: live refresh uses it); this makes `supabase start` lighter. Studio and Mailpit stay on.
- **Did not switch to the CLI's "experimental local stack"** that `supabase init` advertises; it's opt-in and the stable stack works.
- **`npm audit` shows 4 moderate warnings** in workbox-build's minimatch (pulled in by vite-plugin-pwa 2). Build-time only, not shipped to users; the only "fix" downgrades vite-plugin-pwa a major version, so left as is.
- **PWA uses vite-plugin-pwa `generateSW`** (precaches the app shell) plus `public/push-sw.js` imported into the worker for push + notification clicks. No custom TypeScript service worker.
- **Server-side relative imports in `api/`, `server/`, `shared/` end in `.js`** (e.g. `'../server/http.js'` for `http.ts`). Vercel runs functions with Node's ESM loader, which needs the extension; without it every endpoint crashed on the first deploy. Vite, Vitest and TypeScript map `.js` to the `.ts` file. Browser code in `src/` is bundled by Vite and stays extensionless.
- **Tests always use the rule-based parsers**, even when `GEMINI_API_KEY` is set (`env` in the Vitest config), so they never call Gemini.
- **Renamed StayAhead → Penciled (2026-12-16).** ICS event UIDs changed from `@stayahead` to `@penciled`, so subscribed calendars drop and re-add every event once on their next refresh. Seed users are now `dev@penciled.local` / `other@penciled.local`.

## Data model
- **Recurring patterns store local wall-clock `time` + weekdays**, not UTC instants, and are expanded in the user's timezone. Storing UTC for a weekly 2pm class would shift it by an hour at every DST change. One-off instants (event starts, due dates) are `timestamptz` (UTC) as CLAUDE.md requires; date-only fields (semester/class ranges, `repeat_until`, completion dates) are `date`.
- **Composite foreign keys `(parent_id, user_id)`** on every child table, so a row can never point at another user's row even by guessing a UUID (RLS alone doesn't check FK targets).
- **Multi-day events are one-off events with a duration over 24h**; no separate "span" repeat type.
- **Weekly event occurrences** fall on the chosen weekdays on or after the event's first date (`starts_at`), at the same local time.
- **DST edge cases:** a wall time skipped by spring-forward (02:30) resolves to the later side (03:30); a repeated fall-back time resolves to its first occurrence.
- **Seed data is relative to "now"** so the calendar always has current content after `npm run db:reset`.
- **Table grants are explicit, including for `service_role`** (migration `grant_service_role`). The hosted project doesn't grant table access automatically the way local Supabase does, so server code couldn't read or write until this was added. The same migration backfilled profiles for accounts created before the schema existed (a missing profile left the calendar blank).
- **Sign-ups are open, with "Confirm email" off** (Ethan, 2026-12-15). Anyone can make an account. Supabase's free email sender allows only a few emails an hour, which blocked sign-ups while confirmation was on. If fake sign-ups become a problem, turn confirmation back on with a free custom SMTP sender.

## UI
- **Week and day views are time-ordered lists per day** (7 columns on laptop, stacked on phone), not an hour grid. Plain and readable now; an hour grid is design work for later.
- **Projects render as due-time markers** like assignments and quizzes (they have a due date, not a time block). Exams render as blocks (default 60 min if no length).
- **Calendar view + date live in the URL** (`/?view=week&date=2026-12-15`), so back/forward and reloads keep your place.
- **Type toggles are saved in `profiles.hidden_types`**, so they follow you between phone and laptop.
- **Completing a class marks every meeting of that class on that date** (per-date completion key); a class rarely meets twice a day.
- **Playwright browsers live in `node_modules`** (`PLAYWRIGHT_BROWSERS_PATH=0`, set by the `e2e:install` / `test:e2e` scripts), so nothing is installed outside the project.
- **Event form uses start date/time + end date/time** (duration is computed). One shape covers short events and multi-day spans; weekly events default to the start date's weekday if no day is ticked.
- **Saving a class inserts its new patterns before deleting the old ones**, so a failed save never leaves a class without its schedule (supabase-js has no client transactions).
- **Editing a quick-added item sets `is_edited`**, which removes its Undo (CLAUDE.md: undo available until edited).
- **Lint rule `react-hooks/set-state-in-effect` is off**: pages load data with fetch-in-`useEffect` since there's no query library, and that rule flags the pattern.
- **Cross-feature imports are blocked by ESLint** (`no-restricted-imports` on `src/features/**`).
- **Every semester, current or archived, has its own page** (`/semesters/:id`, opened from its name on Classes or Archive). It lists the semester's classes and lets you edit the name and dates, add a class, archive, or unarchive. A semester archived because it ended comes back when its end date moves to today or later.
- **"Create account" shows a "check your email" message** when Supabase holds the session until the email is confirmed (only matters if confirmation is turned back on).
- **Frontend layout redesign (2026-12-16)**, full rationale in `docs/frontend-layout.md`: bottom tab bar on phone (Calendar, Classes, Inbox, Settings) and a sidebar from 760 px; one add sheet behind a highlighter "+" (the always-on quick-add bar is gone); type toggles behind a filter menu; phone month view shows bars and rings with the selected day's agenda below instead of truncated chips; item details in a bottom sheet with one primary "Mark done"; forms with a sticky Cancel/Save bar and optional fields behind "+" chips; sign out moved into Settings. "Review" is called "Inbox" in navigation (route stays `/review`).
- **Week and day views are agendas on phone** (one-tap ring, swipe right to mark done) and an **hour grid from 1000 px** with drag to reschedule. Only one-off events and coursework drag: classes and weekly events are series, and moving one occurrence would move them all. A move sets `is_edited`; its Undo restores the old time and flag.
- **New classes start on an unused preset color** (the first one no current class has).
- **Quick-add preview** (`POST /api/quick-add` with `preview: true`) plans the add with the rule parser only and writes nothing, so typing never spends Gemini quota. The add sheet stopped showing it (2026-12-17): the guess above the field was distracting; the endpoint stays for tests.
- **Own keyboard on phones** (2026-12-17, `src/components/sketch-keyboard/sketch-keyboard.tsx`): the add sheet's field is `inputMode="none"` on touch phones and the sheet shows a notebook-page keyboard (letters, 123 symbols, mic, space, Add) that fits the pencil look. Costs: no emoji or other languages there. Typing works like the iPhone's (2026-12-17): a key commits when its finger lifts or as soon as the next finger lands, every point maps to its nearest key (likely next letters get slightly bigger invisible targets), and the keys never re-render while typing; Shift caps lock, accelerating Delete, space-bar caret drag, double-space period, and a suggestion bar with conservative autocorrect (Delete right after undoes it and remembers the word). The word list is hand-written (`keyboard-wordlist.ts`, ~17 KB gzipped, loaded only on phones) plus the user's class names and recent event titles. Laptops and hardware keyboards keep the normal field. Since 2026-12-18 every other phone text field uses it too (`src/app/phone-keyboard.tsx`: scratch pad, forms, review edits): it docks at the bottom while a text, search, link or phone field or a textarea has focus, the field scrolls above it and sheets sit on top of it; textareas get return, one-line fields get done (puts it away), and link and phone fields get no auto-capitals or corrections (phone fields open on 123). Email, password, number, date and time fields keep the system keyboard or picker (autofill, number pad, pickers). The phone + button becomes the sheet's × itself (`fab-morph.ts`). Since 2026-12-18 it pulls the sheet: it lifts off its spot, the sheet catches up from the bottom of the screen within the first instant, and the two travel as one on a no-bounce spring (Apple's default, 0.5s) while the + turns into the ×; closing, the × carries the sheet down (0.4s), lets go near its spot so the sheet slides off, and settles as the +. No overshoot or hop (the old version flew past the corner and dropped back). Either direction can interrupt the other and starts from where things are on screen.
- **After tester feedback (2026-12-16):** a "Due soon" list (overdue plus the next 7 days) under the phone month grid and in the laptop sidebar; the "+" button only on Calendar; one-tap rings to complete due items in the month grid, each with an Undo toast; "Open class" is the primary action in a class's sheet; laptop keyboard shortcuts (← → T M W D); short times ("2pm").
- **Font is self-hosted** (`public/fonts/`, Atkinson Hyperlegible Next, OFL): works offline in the PWA and makes no third-party request. One family, chosen for legibility at a glance.
- **Light or dark is a choice in Settings, saved to `profiles.theme`** (Ethan, 2026-12-16; default light). `index.html` applies a local copy before first paint so there is no flash. Every color is a CSS variable in `styles.css` (dark block on `:root[data-theme="dark"]`). Class colors are shown as tints with a solid edge, so text stays readable whatever color is picked.

## Quick add
- **Parsers return local date + time strings**; the server converts them with the user's timezone. chrono gets a reference date whose machine-local fields equal the user's wall time, so it works on a UTC server.
- **Gemini also tidies the title and location**: fixes obvious (dictation) spelling mistakes, sentence-case titles, capitalized place names, course codes in capitals. It doesn't add words or "correct" unfamiliar names. Learned defaults still match because titles are compared lowercased. The rule parser keeps the text as typed.
- **Gemini failures fall back to the rule parser** (bad key, quota, network, malformed output), so quick add never breaks because of AI.
- **Gemini is called with plain `fetch`** and a JSON response schema; default model `gemini-3.5-flash-lite`, override with `GEMINI_MODEL`.
- **Missing pieces:** no date → today; no time → learned time if consistent, else the next full hour; no duration → learned, else 60 min. Coursework with no time is due 23:59 (exams 09:00).
- **Learned defaults also copy the color** of the matching past events (cheap, and keeps "Parties" purple). Listed in the "filled" note so a wrong guess is visible.
- **Gemini picks a color when no same-name event has one**: it gets the saved colors (by name) and up to 30 recent colored event names, and may choose one only when the item clearly fits ("Frat party" → Parties, "Barkada" → "Barkada practice"'s color); otherwise none. The answer is limited to the offered colors. Without Gemini, color comes only from exact name matches.
- **One past event with the same name is enough** to fill every missing field, start time included (Ethan, 2026-12-16).
- **Coursework needs a coursework word and a class match** (course code like "CS 3500"/"cs3500", or a distinctive name word of 5+ letters, ignoring generic words like "design"). Otherwise the item is an event.
- **The quick-add endpoint accepts either a session JWT (in-app bar) or the quick-add token**. Token requests use the service client, so server code always filters by `user_id` explicitly.
- **Laptop voice input** uses the browser's Web Speech API when available (mic button); iPhone voice goes through the Shortcut's dictation.
- **Notification/toast links open the item** with `/?view=day&date=…&open=<item key>`.

## Canvas + review
- **Canvas connects through the Calendar Feed link, not a token** (Ethan, 2026-12-15): Northeastern tokens expire every 30 days; the feed link doesn't. Costs: no submission status (no completion from Canvas), type guessed from the name, and only what Canvas's feed holds (past 30 days to a year ahead, up to 1,000 items). The link is stored encrypted like the token was. The server only fetches https `/feeds/calendars/user_….ics` links on a named host, with redirects refused.
- **Canvas item links point at the assignment** (`/courses/<c>/assignments/<a>`), built from the feed's ids, because the feed's own URL changes with the due month.
- **Course names in Settings are Canvas course codes**: the feed only carries the code in brackets after each title.
- **No `api/canvas-courses` endpoint** (it was in the plan): the course list lives in `canvas_courses`, which the browser reads and updates (matching) directly under RLS. One less endpoint.
- **Courses are auto-matched once by course code** ("CS 3500" ↔ a class named "CS 3500 …") on first sight; anything else waits as "Don't import" until matched in Settings. Assignments of unmatched courses are skipped, not queued.
- **Exam words win over "quiz"**: "Final Exam Quiz" is an exam.
- **Change detection uses a fingerprint** of title, due date, kind and Canvas link.
- **A fingerprint already pending, rejected or approved is never re-queued.** This keeps rejected items hidden until Canvas changes them, and also means an approved item you later delete doesn't come back unless Canvas changes it.
- **A newer Canvas version replaces an older one still pending** in the review list.
- **"Approve all" approves everything except likely duplicates, which it rejects** ("reject pre-selected"); each duplicate row also shows Reject first with "Approve anyway".
- **Edits before approval are validated per kind** with Zod (`shared/review.ts`). IDs are validated as GUIDs, not strict RFC UUIDs, because the seed uses readable fixed IDs.
- **Sync always runs with the service client** (it needs the encrypted feed link); every query filters by `user_id`.
- **The daily cron syncs users with a saved feed link**; with `CANVAS_USE_FIXTURES=true` it syncs everyone (local dev).

- **Canvas items already past due arrive marked done** (the feed has no submission status); the user can untick "Already done" before approving.
- **Inbox decisions can be undone** (`action: 'undo'`): approving stores what it created or replaced in `payload.undo`, and undo reverses it and puts the item back to pending. Items approved before this have no undo info and are refused.

## Syllabus
- **The browser uploads the PDF straight to the private bucket** (`<user_id>/<class_id>/<file>`, storage RLS), then calls `POST /api/syllabus`, which downloads it with the user's JWT. The server refuses paths outside that class's folder.
- **Gemini reads the PDF itself** (inline PDF part) when a key is set; otherwise unpdf extracts text and line-based rules find: instructor line, first email/phone, "office hours" lines (days + time range + "in <place>"), and exam/midterm/final/test lines with a chrono-parsable date (lines with "%" are skipped as grading tables). Years are inferred from the class start date.
- **Exams with no stated time default to 09:00** for the review item (editable before approving).
- **Other dated coursework is read too** (homework, papers, quizzes, projects): assignments and projects default to 23:59, quizzes to 09:00.
- **Office hours are merged and deduped:** findings with the same times and place become one pattern with several days, and days the class already has at that start time are dropped.
- **Duplicates:** a syllabus item on the same local date and of the same kind as Canvas coursework of the same class (already on the calendar, or still pending in review) is tagged.
- **Re-uploading a syllabus doesn't re-queue** findings already in the review list (any status), keyed by class + kind + date/title.
- **Approving teacher contact fills only the fields found**; it never blanks out what's already on the class.

## ICS feed
- **Recurring items use `DTSTART;TZID=<IANA zone>` + `RRULE` + `EXDATE`** (completed dates) with no `VTIMEZONE` block. Apple and Google Calendar resolve IANA zone names; this keeps the feed small. If a client ever shows times shifted, adding a generated VTIMEZONE is the fix.
- **Durations use `DURATION`** instead of `DTEND`, which covers multi-day events too. Due-time items (assignments, quizzes, projects) are 15-minute events titled "Due: …" at the due time; exams use their length (default 60 min).
- **The feed includes all items, not a date window** (small scale). `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` ask clients to refresh every 6 hours (Google refreshes on its own schedule regardless).
- **Office hours are not in the feed** (class page only, per CLAUDE.md).
- **Unknown/old tokens get 404**, not 401, so the URL doesn't reveal anything.
- **Settings shows the link once when made**, plus a `webcal:` link for one-tap Apple subscribe.

## Scratch pad + PWA
- **The scratch pad lives in `profiles.scratch_pad`** (one note per user), saved 600 ms after typing stops and flushed on close. The button is disabled until the profile has loaded, so an empty pad can never overwrite the saved note.
- **Push subscriptions are stored now** (`push_subscriptions`, upsert per device endpoint). "Turn on notifications" needs `VITE_VAPID_PUBLIC_KEY` set; production needs its own keys (see README → To do).
- **Push sends with the `web-push` package** once `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are set; otherwise it logs. The server derives the public key from the private one, because `VITE_` vars aren't in `process.env` during local dev. A device the push service reports gone (404/410) is deleted; any other push error is logged and swallowed so it never fails the quick add, sync or upload behind it.
- **No push for the in-app quick-add bar**: it already shows a toast with Undo. Token requests (Shortcut, laptop) get the push.
- **Headless test browsers can't test push** (Playwright's Chromium context is incognito, which has no Push API), so push is verified only up to the permission/subscribe call.
- **Vite config env handling:** real environment variables win over `.env`; `.env` values refresh on every config reload; `VITE_` vars are left to Vite. (Before, a stale empty value could stick until the dev server was restarted.)

## Round 2 UI (2026-12-16, Ethan's review)
- **No check rings and no "Marked done" toast.** Done shows as gray + strike-through; mark done is in the item sheet or a swipe on the phone agenda. Screen readers hear "Marked done: …" from a hidden status line. Undo stays where the app acted for you or a slip is easy: quick add, Inbox decisions, drag to move.
- **Every done/not-done change calls `notifyDataChanged`**, so Due soon and class pages update with the calendar.
- **Coursework is cut at midnight for display**: an exam due 11:59pm ends with its day; due items take a 45-minute-tall block ending at the bottom of the day. Nothing about the stored due time changes.
- **Hour grid shows all 24 hours** (64 px per hour), scrolled to now on today's period or to 8am / the first item. Overnight events under 24 h continue at the top of the next day (flat edges where they cross midnight). Events of 24 h or more are one bar in an "All day" row across the columns they cover.
- **Items with no color are pencil yellow** (`DEFAULT_COLOR`); gray is reserved for done.
- **Classes page is notebooks** (2026-12-16, option C of four drawn on a design canvas): a thin bar with the title, one tab per current semester (plus Past → `/archive`), a "…" menu (semester dates, edit or archive, add semester) and New class; then one card per class with a spine in its color, the next class meeting, the next three open items and a to-do count. The last tile adds a class from a dropped syllabus PDF. The course code is not a column: it's read off the front of the name (`splitName`). The Classes pages are not capped at 1180px.
- **Class page**: details in a left column (on top on phones); coursework on the right with To do / Done tabs and counts, To do by default. To do is grouped Overdue / This week / Next week / Later (weeks start Sunday), each row with a date block and a kind tag; Done is most recent first. All the class's coursework is loaded, so overdue and past work show.
- **The add sheet has no Class link**: classes need a semester and are added on the Classes page.
- **New class from a syllabus** (2026-12-16): the New class form takes a PDF, uploads it to `<user>/drafts/<uuid>/`, and `POST /api/syllabus-draft` fills every field (name with course code, room, weekly meetings with their own rooms, dates if stated, professor, office hours). The color is Gemini's pick for the subject, then a subject keyword table (`pickColor`), skipping colors the semester's other classes use. Nothing is written until Save; Save moves the PDF to the class folder and the usual `/api/syllabus` pass sends exams and due dates to the review list. That pass skips a teacher-contact card when the class already has the same contact.

## Round 3: classes and settings (2026-12-16)
- **Class page coursework opens a sheet** like the calendar's item popup (Mark done / not done, Edit, Canvas link). It lives in the classes feature (`coursework-sheet.tsx`) because features don't import each other; the calendar's `ItemPopup` depends on calendar internals.
- **Edit class is a pencil beside the class name**, not in the top bar.
- **No per-meeting room or teacher phone in the class form.** Old values stay in the database untouched (hidden, not deleted); the class page no longer shows them.
- **Own color picker** (`src/components/color-picker.tsx`, math in `src/lib/color.ts`): saved colors plus one "Choose a color" swatch that opens a hue/saturation wheel, a brightness slider, a hex field and a live preview of the color and its calendar chip. No preset row and no native `<input type=color>`. The presets in `shared/colors.ts` remain only for picking a class's automatic color.
- **Syllabus dates fall back to the semester**: when the syllabus gives no first/last meeting, the draft uses the first and last semester days that fall on a meeting weekday (`fitDates`).
- **Reload and auto-refresh**: a Reload calendar button, plus a reload when the tab comes back into view (at most every 5 s). The 60 s poll was replaced on 2026-12-17 by Supabase Realtime: the calendar tables and review_items are in the `supabase_realtime` publication, and any change reloads open screens within about a second (one reload per 300 ms burst). RLS limits insert/update messages to the owner; deletes carry only the row id.
- **Settings is a thin bar (account and Sign out on the right) over three grouped cards**: Canvas and Other apps (calendar subscription, quick-add key) on the left, Preferences (appearance, time zone, notifications, saved colors) on the right; one column on a phone. Each setting is a row: name and a one-line why on the left, its control on the right. Canvas: status beside the title and "Checked … ago" beside Sync now; the saved link shows as a masked hint (`host/feeds/calendars/…last4.ics`, built server-side from the decrypted link, never the link itself) with Replace and Disconnect; course→class matches sit in a collapsed "Courses and classes" disclosure. The Canvas card's data is fetched when the app opens and kept in memory, so Settings never shows a loading screen.
- **New Inbox items get a notice**, bottom right on a laptop and at the top on a phone (clear of the tab bar, + button and Undo toast): it slides in, a bar counts down 3 seconds (paused while pointed at or focused), then it slides out. Only an increase in the pending count triggers it, never the first load, and not while the Inbox is open. (Its look, place and timer are superseded by "One notification format" below: it now sits at the bottom like every other notification.)

## Semesters: tabs, archive, delete (2026-12-17)
- **Semesters archive only by hand.** No more archiving after the end date: every semester has a tab on Classes, by start date, until it's archived (`is_archived`). "Past" is now **Archived** (the `/archive` page, its back links and texts). Archived semesters still show on the calendar. Supersedes the auto-archive rules above.
- **Semester header row**: the selected semester's name and dates, its "…" menu beside the name, and New class (primary) on the right, above the notebooks. The top bar holds only the title and tabs. The "…" menu has direct actions with icon tiles and a one-line hint each: Edit semester, Archive semester (with confirm), then, set off by a rule, Add semester.
- **Delete a semester** only from its page, in two steps: "Delete semester" opens a box saying what goes (its classes, their coursework and syllabi), and "Delete forever" stays disabled until the semester's name is typed. The database cascade removes classes, meetings, coursework, completions and review items; the syllabus PDFs are removed from storage after the rows are gone.

## Quick add for coursework and "done" (2026-12-17)
- **Quick add knows the current classes.** It loads them with their meetings once and gives Gemini the `{id, name}` list; Gemini's `classId` wins, then `matchClass` (course code, a two-word abbreviation like "diff eq" or "lin alg", then a distinctive name word). One shared word ("Design club") never counts.
- **Tests and quizzes with no time start at that day's class meeting**; a test lasts the meeting unless a length is said. No meeting that day: exam 9am, quiz 11:59pm. Assignments and projects stay 11:59pm.
- **"Done" sentences mark one existing item done** ("diff eq class canceled Monday", "statics homework submitted"): the class meeting that day, else the class's open coursework of that kind (date said, then shared title words, then nearest due), else an event sharing a title word on that date or in the next 7 days. Class meetings and weekly events complete per date. Nothing found → 422; already done → 409. (Matching superseded by "Smarter done sentences" below.)
- **Gibberish writes nothing**: the parser returns `unclear` and the endpoint answers 422 with a message, so an accidental action-button press adds no junk.
- **Push and toast are one short line** ("Lunch with Sam at Tatte Fri 3–4pm", "Statics homework due Thu 11:59pm", "Marked done: MATH 2331 Mon"); no "Added:" prefix or body. The day is left out for today, a weekday within 6 days, else "Jan 13".

## One notification format (2026-12-18)
- **Every in-app notification is the same toast** (`src/components/toast.tsx`): quick-add Undo, calendar and Inbox Undo, the Inbox notice ("View", opens the Inbox) and plain messages. They stack at the bottom, newest on top, beside the + on the phone calendar; the Inbox notice has its own lane, so it and an Undo stack instead of replacing each other.
- **No close button.** A notification leaves when its countdown runs out (or its action is pressed). The countdown is the action button's fill, running out over 6 s: the new item's color for a quick add, the yellow accent otherwise; a plain message gets a thin yellow bar instead. Pointer or focus on it (or a sheet over it) holds it full; it starts over when let go.

## Popups and the add sheet (2026-12-18)
- **A popup closes only with its ×.** Sheets and dialogs (`Modal`: quick add, item popup, coursework sheet, scratch pad) no longer close on a backdrop click or Escape, so clicking around inside the add sheet never loses a sentence. Their owners still close them after an action (a successful add, Save, Delete, following a link). The small "…" and filter menus still close on an outside tap: they are menus, not popups.
- **The page keeps its scrollbar's room** (`scrollbar-gutter: stable` on `html`). `Modal` hides the page's overflow while open; with always-visible scrollbars (Windows, macOS "always show") that used to remove the scrollbar and shift the whole layout 15px on every open and close of the add sheet. While a popup is open the reserved strip is dimmed with the backdrop.

## Smarter done sentences (2026-12-18)
- **Quick add understands cancel / mark-done sentences loosely**: verbs and their typos ("cancel", "cancle", "mark as done", "skip", "no … class", "is off", "finished", "turned in"…), class names by course code, subject letters ("econ"), acronyms ("OOD"), shortenings and nicknames ("diff eq", "phys", "fundies"), and typos ("differnetial", "calss"). Code: `server/quick-add/fuzzy.ts`, `match-class.ts`, `plan-done.ts`.
- **Every candidate is scored**: the named class's meetings, all open coursework (class, kind and title words as bonuses; a clashing number or an unexplained distinctive word rules an item out) and events. Open beats done, the stated day beats other readings, then nearest in time. Below a minimum score nothing is written.
- **A date can mean more than one day**: a month and day with no year ("december 7th", "the 7th") tries the nearest such day first, past or future; a bare weekday tries the coming one, or the one just gone in the past tense ("was canceled Monday").
- **Clear refusals instead of "Couldn't find"** when the item exists but the sentence can't single it out: "CS 3500 doesn't meet on Sat, Dec 19", "4 classes meet on Mon, Dec 21 … Say which one", "More than one … matches". "Couldn't find X to mark done." is kept for nothing plausible at all, and gibberish still answers "Didn't catch that".
- **Weak cues fall back to adding**: a bare "Skip …" or a leading "No …" that matches nothing is added as an event when it reads like one ("No Shave November kickoff Fri 6pm").
- **Without Gemini, an undated brand-new name with no learned defaults is refused as unclear** ("blorp zing"), as it already was when Gemini is down. With Gemini (production) Gemini decides.
