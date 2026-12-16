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
