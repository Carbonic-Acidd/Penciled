# Penciled redesign report

The front end was redone around the logo, "a friendly pencil on good paper", on the branch `redesign`. Nothing is
pushed, merged or deployed. The schema, auth, API functions, Canvas sync, Gemini and `.env*` are untouched. The only
backend code that runs differently is what the UI calls: it calls endpoints that already existed, at new moments.

The audit, the design system and the keep/merge/automate/remove decision for every button are in `REDESIGN_PLAN.md`.
The colour study is in `design/color-schemes/`.

## What changed and why

**Identity.**
- The logo's own colours are the palette:
  - cream paper `#FCF8EC`
  - charcoal ink `#343434`
  - pencil yellow `#FCD056`
  - eraser pink `#F09A92`
  - graphite `#919191`
- Yellow is only ever a fill (the add button, primary buttons, today), always with the logo's charcoal outline and a
  small drop shadow, so it never carries text contrast on its own.
- Dark mode is graphite paper (`#252523`), not black.
- The display face is the system's rounded font (`ui-rounded`), to echo the rounded wordmark. No font file was added.

**The pencil interactions.** Each is under 300 ms, and none run under reduced motion.
- A drawn pencil underline marks the active tab, view and field.
- A hand-drawn check ticks itself when you mark something done.
- An eraser swipe plays when you delete or reject.
- A graphite squiggle is the loading state.

**New icons.**
- The pencil-"p" mark as a clean SVG: `design/mark.svg`, plus a simplified `mark-small.svg` for 16–32 px.
- `favicon.svg`, and `favicon.ico` at 16, 32 and 48.
- A 180 px apple-touch icon on opaque cream.
- PWA 192 and 512 icons, plus a 512 maskable icon with the mark at 60 %.
- Manifest and meta tags updated, with theme colours for light and dark.
- `npm run icons` regenerates them all.

**Screens.** Every screen was restyled on the new system: shell, calendar (month, week, day, hour grid, agenda),
item popup, add sheet, Inbox, Classes, semester and class pages, all forms, Settings and sign-in. Layout and flows
were kept where they already worked; the changes below are the ones that remove friction.

**Easier to use.**
- **Adding.** The add sheet closes the moment you press Enter, and an "Adding…" toast follows. You can add the next
  sentence straight away. If the add fails, the sheet comes back with your sentence and the error.
- **Messages.** Only one toast shows at a time.
  - It sits beside the + button and never covers it.
  - It waits while you hover or focus it.
  - Ctrl/⌘+Z presses its Undo from anywhere.
- **Due soon.** It always shows, with "Nothing due in the next 7 days." when it's empty. Opening an item from it
  keeps you in the view you were in.
- **First run.** A new user sees "Start with your classes" on the empty calendar, and "Start with your semester" on
  Classes.
- **Canvas.**
  - Saving the feed link syncs at once.
  - Matching a course to a class imports its work at once.
  - The Inbox says when Canvas courses aren't matched yet and links to the place to match them.
- **Phone.**
  - Swiping changes the period only on a clearly sideways swipe, so a slanted scroll doesn't.
  - The week view opens scrolled to today.
  - The header fits at 360 px.
  - Hover tints only appear on devices with a real pointer.
- **Forms.**
  - Errors appear next to the field and take focus, scrolling into view.
  - Semester dates can't end before they start, with a plain message instead of a database error.
  - A blank office-hours row is ignored.
  - The event Link accepts "example.com" and adds `https://`.
- **Keyboard and screen readers.**
  - A skip link.
  - Every page names the tab ("Inbox – Penciled") and focuses its heading.
  - Focus never falls to the page body: when a row finishes, a page changes or a button works in place, focus goes to
    the heading or comes back to the button.
  - Toasts are announced, once per message, including "Press Control Z to undo" and "Undone."
  - Readable names on calendar items ("Reflection essay, due 11pm, overdue", "…, done").
  - The phone month grid is one Tab stop, and the arrow keys move the day.
  - The laptop month grid's day numbers are out of the Tab order (press D for the day view).
  - Focused rows scroll clear of the phone tab bar.
- **Contrast.**
  - All text meets WCAG AA in light and dark.
  - Field borders meet 3:1.
  - Completed items fade through colour, not opacity, so their text stays readable.

## Buttons removed or automated

| Before | After |
|---|---|
| Calendar title was a button that jumped to today | Plain heading; the yellow **Today** pill (shown only away from today) does it |
| Inbox "…" menu with Reject all and Check Canvas now | Two quiet text buttons, always visible; no menu |
| Semester "…" menu with Edit and Archive | The semester name opens its page, which has Edit and Archive |
| Save Canvas link, then press Sync now | Saving the link syncs automatically and reports what came in |
| Match a course, then press Check Canvas now | Matching a course syncs automatically |
| Add sheet stayed open on a spinner until the server answered | Sheet closes on Enter; the result arrives as a toast with Undo |
| Several toasts stacked, older Undo buttons hidden underneath | One toast at a time; Ctrl/⌘+Z presses Undo |
| Tabbing to Undo before it timed out | The toast waits while focused or hovered; Ctrl/⌘+Z works from anywhere |

Every capability is still there. Nothing was removed without an automatic or merged replacement.

## Colour scheme: 1, "True to the logo"

I built three schemes, each shown on the main calendar at laptop and phone size: true to the logo, soft pencil and
bold yellow. The comparison is in `design/color-schemes/README.md`.

Scheme 1 is the only one where the app and the logo look like the same object. It keeps the most calm whitespace,
and its colours compete least with the class colours. It passes AA with margin: body text is 11.7:1 and the faintest
text 5.1:1.

The other two lost:
- Scheme 2 drained the pencil to mustard, and its contrast margin was thin (4.5:1).
- Scheme 3 was loud, closer to a highlighter than a pencil.

The palette lives as CSS variables at the top of `src/app/styles.css`. There is no in-app theme picker.

## Decisions I made

- **Logo file.** The brief said `design/logo.png`; the real file is `design/Polished Penciled Logo on Cream.png`. I
  used it and committed it.
- **No new font.** `ui-rounded` shows on Apple devices; elsewhere it falls back to the existing Atkinson Hyperlegible
  (which keeps its slashed zero).
- **One CSS file**, as the project rules require. Parallel agents each owned a marked section of
  `src/app/styles.css`.
- **No new dependencies**, and no UI framework.
- **No jsdom.** Vitest runs in Node, so component behaviour is covered by Playwright and pure logic by unit tests
  (`erase.test.ts`, `with-scheme.test.ts`).
- **E2E server.** The e2e suite starts its own dev server on port 5174, with Gemini off (it uses the rule parser) and
  `--bypass-lock`, so it can run beside your dev server.
- **Sentence case** everywhere, not Title Case.
- **Native `confirm()`** kept for deletes. It's accessible, works offline and needs no new UI. A weekly event's delete
  confirm now says every week is removed.
- **Yellow, used sparingly.**
  - Only one yellow button per screen: Approve all in the Inbox, Save in forms, Mark done in the popup. Inbox card
    buttons are outlined.
  - The yellow "All caught up" sticker in the empty Inbox stays as the one celebratory moment.
- **"Mark done" stays primary on events**, since the product rules make events completable.
- **Toasts** hide while a sheet is open, and only one shows at a time.
- **The + button's name** stays "Add"; the field inside the sheet is "Quick add".
- **No arrow-key model on the laptop month grid.** Its day numbers left the Tab order instead, which cut it from 94 to
  59 stops; D opens the day view. The phone grid got arrow keys because it has one target per day.
- **Removing a saved colour** fails safely: the row comes back if the delete fails.
- **Course matching** syncs only when you choose a class, not when you set "Don't import".

## Test results

- `npm run check` passes: typecheck, lint, and 122 unit and integration tests in 23 files. The baseline was 118;
  new tests cover `erase` and `withScheme`.
- `vite build` succeeds.
- Playwright: 9 of 9 tests pass at 390 × 844 (touch) and 1280 × 820, in `tests/e2e/core.spec.ts` plus the existing
  smoke test:
  - sign in and move around the calendar
  - add, edit, complete and delete an item
  - review list: reject, undo, reject all, empty state
  - settings, scratch pad and the keyboard add shortcut
  - Cancel on an edited form asks first (decline keeps you there, accept leaves)
- **Reviewers.** Three reviewer agents drove the real app: a first-time user, a busy phone student, and a
  keyboard/screen-reader user. All high and medium findings were fixed.
  - Round 1 found 3 highs per reviewer (9 in all), plus mediums. All front-end ones were fixed.
  - Round 2 confirmed those fixes and found new issues:
    - First-time user: 0 highs.
    - Phone student: 1 high (a long toast covered +).
    - Keyboard/screen reader: 2 highs (focus loss after Check Canvas now; rows hidden under the tab bar).
  - All of those, and the round 2 mediums, are fixed and checked in a browser: focus stays put, the toast clears +
    at 360/375/390, and 25 Tabs through the phone page left nothing hidden.
- **Final web-design-guidelines pass:** 1 high and 9 mediums, all fixed; see "Final guidelines pass" below.

## Final guidelines pass

A final review against the Web Interface Guidelines (bundled rules in `.claude/skills/web-design-guidelines/`) covered
every front-end file: `index.html`, `src/app`, `src/components`, `src/features` and `src/lib`. It found 1 high, 9
mediums and 33 lows. Most predate the redesign. All the high and medium ones are fixed:

- **High: unsaved form edits were lost without warning.** The event, coursework and class forms now ask "Leave
  without saving?" on Cancel, on in-app navigation (for example a sidebar link) and on reload or closing the tab.
  Saving or deleting doesn't ask. This is covered by a new e2e step.
- **Coursework Save** is disabled while saving, so a double tap can't create a duplicate.
- **Deletes** in the three forms now check for errors: on failure you stay on the form with a message, instead of
  being sent away as if the item were deleted.
- **Failed actions now explain themselves.** Mark done, drag-to-move and Undo on the calendar, and mark done in Due
  soon, say "Couldn't … Check your connection and try again." Before, they failed silently.
- **Laptop month-grid chips** now name their day ("Essay, due Mon, Dec 14 11:59pm"), and "+N more" says which day.
- **The saved-colour name field** has a label.
- **Phones in landscape** get the laptop layout, which now respects the notch (safe-area insets).

The guidelines lows are listed under "Remaining low-priority issues".

## Remaining low-priority issues

- "Undo add" from an item's popup removes the item without a confirmation toast. It's announced only by the popup
  closing.
- Ticking the last Due soon item shrinks that section by one row, so the content below moves up about 34 px.
- After you open an overdue item from Due soon, the agenda starts at that past day. Tap today in the grid to get back.
- Long sentences scroll sideways inside the one-line add field.
- With items in the Inbox, the unmatched-courses note only appears right after a check, not on reload.
- "Add your semester" on the empty calendar opens Classes, so it takes one more tap to reach the form.
- Coursework rings in the month grid are grey, while Due soon shows the class colour.
- The phone week view's agenda items don't repeat the weekday in their names; the day heading before them gives it.
- After you create the subscription link, focus goes to the page heading, not the Copy button.
- The pencil underline's hover band can leave a faint 1 px artifact on some zoom levels.
- The login page squiggle sits a few pixels off-centre at some widths.
- The dark-mode + button's outline is faint.
- The mark's paths are duplicated in `design/mark.svg` and `src/components/logo-mark.tsx`.
- There is no semester delete. It wasn't there before either; archive covers it.
- **Unsaved changes on browser Back.** The browser's Back button and the iOS back swipe still leave an edited form
  without asking. A router-level history trap was more code and risk than this needs. Cancel, links and reload do
  ask.
- **Low findings from the guidelines pass:**
  - Single-key shortcuts (N, T, M, W, D, arrows) can't be turned off (WCAG 2.1.4).
  - Some errors show the raw server message without a next step (sign-in, syllabus, Inbox edits).
  - A few failed saves are silent: hide-types filter, time zone, saved colour, Unarchive.
  - The scratch pad's last 600 ms of typing can be lost if the app is closed right away.
  - Some phone tap targets are 32–36 px (text buttons, back link, week day headers).
  - Focus rings are clipped on edge-to-edge rows.
  - "Previous" and "Next" don't say month, week or day.
  - The item popup's progress bar has no name.
  - "Edit", "Open class" and the "Added …" toast are buttons, not links, so middle-click doesn't open a new tab.
  - The menu panel stays open when Tab leaves it.
  - Placeholders lack a trailing "…".
  - Cancel on a cold-started form has no in-app history to go back to.
  - Teacher email and phone fields invite autofill of your own details.
  - Body `overscroll-behavior` blocks pull-to-refresh in mobile Safari.
- **Out of scope (server side, not touched):**
  - Quick-add parser quirks: "cs hw 3" and "bio homework" become events.
  - The preview (rule parser) can show a different time than Gemini picks.
  - The "Added …" toast shows only a weekday for far-off dates.
  - Settings can't show whether a quick-add or ICS token already exists without an API change.

## Check by hand

- **iPhone Home Screen.** Check the apple-touch icon (cream, not black corners), the splash and theme colours, and
  that the display font is the rounded one.
- **Android.** Check the maskable icon in a circle and a squircle.
- **Browser tabs.** Check the 16 px favicon in a light and a dark tab strip.
- **Gestures.** Swipe to change period and swipe to mark done on a real phone, plus the iOS date and time inputs.
- **Screen readers.** VoiceOver on iOS and macOS. The checks here used Chromium's accessibility tree, not a real
  screen reader.
- **Canvas.** With your real Calendar Feed: save the link, match a course, and confirm items arrive in the Inbox.
- **Local data.** Run `npm run db:reset`. Reviewer runs left a few test rows and a second test account in the local
  database.

---

# Round 2 (2026-12-16, branch `redesign-2`)

Your review of the first pass, done with the same method: plan (`REDESIGN_PLAN.md` section 4), two subagents in
parallel (theme and logo; class page) while I did the calendar, then three reviewer agents and a web-design-guidelines
pass, then fixes. Nothing is pushed or merged.

## What changed

- **Light / Dark switch** in Settings → Appearance. It defaults to light and is saved to your account, so it follows
  you between phone and laptop. A local copy is applied before the page paints, so there is no flash.
- **Logo in dark mode.** The "overlay" was the mark's outline switching to graphite gray in dark mode. It is charcoal
  in every theme now, as in the logo; on dark paper the outline fades and the yellow "p" stands on its own.
- **Due soon follows done.** Marking something done anywhere (sheet, swipe, any view) removes it from Due soon, and
  marking it not done puts it back. Before, the calendar only reloaded itself.
- **No undo after Mark done.** Gray + strike-through is the feedback; screen readers still hear "Marked done".
  Undo stays for quick add, Inbox decisions and drag-to-move.
- **No check rings** anywhere: calendar, agenda, Due soon, class page, item sheet. Mark done is in the item's sheet,
  or swipe a row on the phone. Done items turn gray (their class color goes).
- **11:59pm never spills over.** Coursework is cut at midnight: an assignment is a block at the bottom of its day
  ("Essay draft · Due 11:59pm"), and an exam due 11:59pm ends with its day. This was the "Final Exam" stuck above the
  next day.
- **Week / day blocks** look like your reference: tinted card, thick edge in the item's color, bold name, then the time
  on its own line, then the location. Hours are taller (64 px), and the shortest block is 45 minutes tall, so name and
  time both fit.
- **Overnight and multi-day events.** The grid shows the whole day, opening at now (or 8am).
  - An event from 11:59pm to 12:59am runs to the bottom of the first day and continues at the top of the next, with
    flat edges where it crosses midnight.
  - Events of 24 hours or more (a vacation) are one bar in an "All day" row across the days they cover, instead of
    being squeezed next to the date.
- **Month view:** chips show only the name, in the item's color, cut off with "…" inside their day. The bug was a
  missing `min-width: 0`, so long names pushed into the next day.
- **Yellow is the default color** for anything added without one; gray now only means done. The now line in week/day
  is pencil yellow with the charcoal outline.
- **Add sheet:** no Class link (classes are added on the Classes page).
- **Class page:** everything about the class sits in one top card: meeting times, location, teacher, email, phone,
  office hours, syllabus link and upload. Below are **Assignments** (assignments, projects), then **Exams** (exams and
  quizzes), each with a count. A **To do / Done** switch shows unfinished work by default, overdue included. Done work
  only shows when you pick Done, and the choice survives Back.

## Buttons removed or automated

| Before | After |
|---|---|
| Check ring next to every due item | Gone; Mark done in the item sheet, or swipe; done = gray |
| "Marked done" toast with Undo | Gone; gray is the feedback (announced to screen readers) |
| Class link in the add sheet | Gone |
| Due soon ring | Row opens the item; done items leave the list on their own |

## Decisions I made

- **Theme storage:** you chose "synced to account", which needs one migration,
  `supabase/migrations/20261216232307_profile_theme.sql` (`profiles.theme`, `'light' | 'dark'`, default light).
  Until it's pushed to production, the switch still works on that device and says it couldn't save to the account.
- **Class page order:** Assignments first, then Exams, the order you wrote them. Quizzes count as exams.
- **No "Upcoming" tab:** To do / Done already splits finished from unfinished; a third list would repeat To do.
- **Drag-to-move keeps its Undo**, since a drag is easy to do by accident.
- **The phone month grid** uses solid dots for due items (hollow ones looked like rings) and bars for blocks; both
  turn gray when done.
- **Overnight event in the agenda:** the after-midnight part shows "12am" in the time column.
- **The phone quick-add toast** is capped at two lines beside the + button; screen readers still hear all of it.
- **Users whose phone is set to dark** now start in light until they switch, because you asked for light by default.

## Tests and review

- `npm run check`: typecheck, lint and 124 unit/integration tests pass (2 new: an 11:59pm exam stays on its day,
  and no color means yellow).
- Playwright: 16 pass at 390 px and 1280 px, and 1 is skipped by design (the hour grid is laptop-only). New tests:
  - Due soon drops a done item and gets it back
  - week/day placement: the 11:59pm exam stays inside its day, the overnight event continues, the trip is one
    All day bar
  - class page To do / Done, including `?show=done` for Back
  - light/dark default, switching, saving and reload
  - no Class link in the add sheet
  - Mark done shows no toast
- Reviewers (first-time user, busy phone student, keyboard/screen reader) plus the guidelines pass found **no high
  issues**. Every medium is fixed:
  - Short 11:59pm blocks had their name run into the time. They now get a one-line name.
  - A real bug: the block's `due` class collided with the Due soon section's margin, which pushed due items 24 px past
    the bottom of the day. Fixed.
  - The after-midnight part of an overnight event now says which day it started ("from Tue") to screen readers.
  - Month chips on later days of a span say "all day" instead of repeating the start time.
  - The Appearance save error is announced (`role="alert"`).
  - Blocks scroll clear of the sticky headings when focused.
  - The phone quick-add toast no longer wraps to 5 lines.
- One reviewer flagged that focus might fall to the page after Mark done from Due soon. It's already handled:
  `usePageFocus` moves focus to the page heading when the focused row disappears.
- **Reviews were cut short at your request.** Each reviewer stopped after a partial pass, so these weren't covered:
  phone week/day, 360 px width, dark-mode screenshots by reviewers, and visible focus on the class page. I checked
  dark mode for the calendar and Settings myself.

## Remaining low-priority issues

- When the week view opens at now, blocks that started earlier are cut at the top, behind the headings.
- Narrow week blocks cut the end time with "…" (for example "10:30am–11:35…").
- Day view of a span's last day still shows it in the All day row even if it ends in the morning.
- Quick add keeps a course code in the title ("CS 3500 assignment") as well as setting the class. That's server-side
  parsing, so I didn't touch it.
- Nothing hints that agenda rows can be swiped.
- The Due soon heading reads "Due soon 1 overdue" without a pause, and its rows don't name the class.
- Week-view day headings don't say they open the day view.
- An empty class no longer suggests uploading the syllabus to find due dates.
- On dark paper, the logo's small graphite tip and eraser holder are faint at sidebar size.

## Check by hand

- **Production database:** run `npx supabase db push --remote` for the theme column before deploying this.
- On your phone, check the logo and Light / Dark switching, and that the 11:59pm assignment sits at the bottom of its
  day.
- The local database is clean: all test rows were removed and the dev user is back on light.
