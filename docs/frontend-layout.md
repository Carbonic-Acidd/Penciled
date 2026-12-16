# Frontend layout

How StayAhead's screens are organized and why. Visual tokens are at the end. Research behind it: NN/g (navigation, bottom sheets, confirmation dialogs, skeletons), Apple HIG and Material 3 (tab bars, sheets, targets), WCAG 2.2, and how Apple Calendar, Fantastical, Google Calendar, Notion Calendar, Todoist, Things, Superhuman, MyStudyLife and Power Planner lay out the same jobs.

## Principles

1. **The calendar is the app.** It opens to the month and everything else is one tap away. Nothing sits above the calendar that isn't used daily.
2. **One way to add.** A single highlighter "+" (bottom right on phone, top of the sidebar on laptop) opens the add sheet: type or speak a sentence, or pick Event / Coursework / Class by hand. This replaces the always-on quick-add bar and the "+ Event / + Coursework" links.
3. **Set-once controls are buried.** Type visibility lives behind a filter button (with a dot when something is hidden). Canvas, the subscription link, tokens, timezone and colors are in Settings. Sign out moves into Settings.
4. **Show the exceptions, automate the rest.** Canvas syncs on open and daily; the Inbox badge appears only when something is waiting; semesters archive by date. "Sync now" stays, quietly, in Settings.
5. **Different things look different.** Classes, exams and events are tinted blocks with a solid color edge; assignments, quizzes and projects are a ring plus a title (an unticked box), which becomes a filled check when done. Done items fade and are struck through, like a planner.
6. **Only filled fields, in forms too.** Optional fields (location, notes, link, teacher, office hours) start as "+ Location"-style chips and expand when tapped or when they already have a value.

## Navigation

| | Phone (< 760 px) | Laptop (≥ 760 px) |
|---|---|---|
| Destinations | Bottom tab bar: **Calendar · Classes · Inbox · Settings**, always labelled | Left sidebar, same four in the same order |
| Add | Highlighter "+" button above the tab bar, on Calendar only (elsewhere it covered list rows and form buttons) | "Add anything…" button at the top of the sidebar; `N` key |
| Scratch pad | Note icon in the calendar header | Sidebar, under the destinations |
| Inbox count | Badge on the tab, only when > 0 | Same, in the sidebar |
| Due soon | List between the month grid and the agenda | Sidebar, under the destinations |

Four tabs, not three: Settings holds Canvas setup, the subscription link and sign out, which a student hunts for at least once a semester, and NN/g's data says hidden navigation is found far less often. Tabs are destinations only; "Add" is never a tab (HIG). Forms hide the tab bar (they are a focused task with their own Cancel/Save).

Archive and semester pages live under Classes. Class pages are full pages (deep, linkable). There's no hamburger menu anywhere.

## Calendar

**Header:** month title (large; tapping it returns to today) · ‹ › · a Today pill that appears only when you've navigated away · Month/Week/Day segmented control · filter button · scratch pad (phone).

**Month, phone:** the grid shows thin color bars for blocks and rings for due items, never truncated text (Apple Calendar list mode, Fantastical). Due items always come first in a day, so weekly classes can't push a deadline into "+N more" (found in usability testing). Tapping a day selects it; the agenda for the selected day and the six days after it sits under the grid. Today's date has a highlighter mark; the selected day has an ink ring.

**Due soon:** unfinished coursework due in the next 7 days, plus anything overdue from the last 14, with a ring to finish it in one tap. It sits under the phone month grid and in the laptop sidebar, and it is hidden when there's nothing due. Overdue items say so in red. Testers kept missing an overdue essay that sat a week back in the grid.

**Month, laptop:** full grid with time + title chips (there's room); class chips show only the course code ("CS 3500"). Due chips have a ring that marks them done. Clicking a day number opens that day. Keyboard: ← → change period, T goes to today, M / W / D switch views.

**Times** are written short: "2pm", "11:45am".

**Week / day, phone:** time-ordered agenda per day. Empty days collapse to one quiet line. Due items have a ring you tap to mark them done in one step, and any row can be swiped right to mark it done; every completion shows a "Marked done · Undo" toast.

**Week / day, laptop (≥ 1000 px):** an hour grid (Google/Notion Calendar). Classes and events are blocks; due items are a ring plus title at their due time; multi-day events sit in a strip under the day headers; a "now" line runs through today. Drag a one-off event or coursework to a new time or day (15-minute snaps, "Moved to … · Undo"). Classes and weekly events don't drag, since moving one would change the whole series.

**Swipe** left/right changes period on phone; the arrows stay visible (gestures are never the only path). A right swipe that starts on an agenda row marks it done instead.

## Item details

Tapping an item opens a **bottom sheet** on phone and a centered dialog on laptop. Header: the item's color edge, its type, the title, and when. Then only the filled fields. One primary action, full width: **Mark done** (or **Not done**) for coursework and events, **Open class** for a class (testers opened the class page far more often than they marked a lecture done). Secondary: Edit, Mark done (classes), Open in Canvas, Undo add. The sheet always has a visible close button; Escape and the backdrop close it.

## Add sheet

Large sentence field with the mic inside it, and an example placeholder. While you type, a line of chips shows what will be added (type, class, when, place; dashed chips come from past events). The preview uses the free rule parser, never Gemini, so the real add can tidy the title. Submit adds immediately and shows the toast ("Added … · Undo"); the sheet closes. Below the field: **Event** and **Coursework** for manual entry, which open with the calendar's selected date pre-filled. Classes are added from the Classes tab (they need a semester and happen once a term).

## Forms (event, coursework, class)

Full pages with a sticky top bar: **Cancel** · title · **Save**. Single column, labels above, 16 px inputs (no iOS zoom). Segmented controls replace 2–4 option dropdowns (Repeat: Once / Weekly; coursework type). The end date only appears for multi-day events. Delete sits at the bottom in red, away from Save, and still confirms because it can't be undone.

## Classes

A list per current semester: color edge, class name, meeting summary ("Mon, Wed, Thu · 10:30am"), teacher. The semester heading has a "…" menu (Edit semester, Archive now) and a "+ Class" button. "+ Semester" and "Past semesters" (the archive) sit at the bottom.

**Class page** is the class's hub (Power Planner, MyStudyLife): header with color and name, when it meets, upcoming coursework (ring markers, tap to edit), then details (location, teacher, office hours, syllabus with upload).

## Inbox (review list)

Renamed from "Review" in the navigation (it's where things wait for you). Header with the count and **Approve all**. Each card: class color and name, source and kind as small tags, the summary, and **Approve** (primary) / **Reject** / **Edit**. Likely duplicates show a warning tag and pre-select Reject. Canvas items already past due are tagged "Past due, added as done" (Edit has an "Already done" box). Every approve or reject shows a toast with Undo. Empty state: "All caught up".

## Settings

Grouped sections in the order a new student needs them: Canvas (status, link, Sync now, course matching) · Calendar subscription link · Quick add from your phone · Notifications · Saved colors · Time zone · Sign out.

## Kept, moved, removed

- **Removed from screen:** the always-visible quick-add bar, the six visibility checkboxes, "+ Event / + Coursework" links, Sign out in the nav, the Archive link in the Classes header, the floating scratch-pad circle. Popover menus close on an outside tap without also triggering whatever was under the tap.
- **Moved:** visibility → filter menu; quick add → add sheet; Sign out → Settings; Archive → bottom of Classes; semester actions → "…" menu; Sync now stays in Settings only (sync is automatic).
- **Kept:** month as home, URL-based view/date, swipe, undo toasts, only-filled-fields popups, per-date class completion.
- **Later:** swipe approve/reject in the Inbox, dragging on touch screens, resizing blocks in the hour grid.

## Visual system

**Idea: a student's planner.** Cool paper, navy ink, and one highlighter. The highlighter yellow is the only loud color and it always means "this, now": today's date, the add button, the active tab, the Inbox badge. Class colors (chosen by the user) carry everything else, as tints so text always stays readable.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#EEF1F5` | `#0F1320` | page background |
| `--sheet` | `#FFFFFF` | `#181D2C` | surfaces, sheets, cells |
| `--ink` | `#16203A` | `#E6EAF3` | text, primary buttons |
| `--ink-soft` | `#5A6378` | `#98A1B5` | secondary text |
| `--rule` | `#DCE1EA` | `#2A3144` | dividers, cell borders |
| `--highlight` | `#FFE14A` | `#F2D544` | today, add, active tab, badge |
| `--focus` | `#3448D6` | `#8C9BFF` | focus ring, links |

**Type:** Atkinson Hyperlegible Next (Braille Institute; free, self-hosted), chosen because a calendar is read at a glance and its digits and similar letters (1/l/I, 0/O) are designed to be told apart. One family, four sizes (13, 15, 17, 30 px), three weights (400, 600, 800). The month title is the one big typographic moment.

**Shape:** radius follows hierarchy: 6 px chips, 10 px controls and inputs, 14 px cards, 22 px sheet tops, a rounded-square "+" button.

**Motion:** sheets slide up and the backdrop fades (fade only with reduced motion); nothing animates on its own.
