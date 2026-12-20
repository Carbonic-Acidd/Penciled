# Frontend layout

How Penciled's screens are organized and why. Visual tokens are at the end. Research behind it: NN/g (navigation, bottom sheets, confirmation dialogs, skeletons), Apple HIG and Material 3 (tab bars, sheets, targets), WCAG 2.2, and how Apple Calendar, Fantastical, Google Calendar, Notion Calendar, Todoist, Things, Superhuman, MyStudyLife and Power Planner lay out the same jobs.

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

**Header:** month title (large, a plain heading) · ‹ › · a Today pill that appears only when you've navigated away (the one way back, plus T) · Month/Week/Day segmented control · filter button · scratch pad (phone).

**Month, phone:** the grid shows marks, never truncated text (Apple Calendar list mode, Fantastical): thin color bars for classes and events, diamonds for exams and quizzes (also one that takes a class's place), dots for assignments and projects. Diamonds and dots are smaller than a bar and share lines, four to a line, so a busy day fits without "+N". Due items always come first in a day and keep at least two lines, so weekly classes can't push the first eight deadlines into "+N" (found in usability testing). Tapping a day selects it; the agenda for the selected day and the six days after it sits under the grid. Today's date has a highlighter mark; the selected day has an ink ring.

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

A list per current semester: color edge, class name, meeting summary ("Mon, Wed, Thu · 10:30am"), teacher. The semester name links to its page (edit, Archive now, Unarchive) and has a "+ Class" button beside it. "+ Semester" and "Past semesters" (the archive) sit at the bottom.

**Class page** is the class's hub (Power Planner, MyStudyLife): header with color and name, when it meets, upcoming coursework (ring markers, tap to edit), then details (location, teacher, office hours, syllabus with upload).

## Inbox (review list)

Renamed from "Review" in the navigation (it's where things wait for you). Header with the count and **Approve all**. Each card: class color and name, source and kind as small tags, the summary, and **Approve** (primary) / **Reject** / **Edit**. Likely duplicates show a warning tag and pre-select Reject. Canvas items already past due are tagged "Past due, added as done" (Edit has an "Already done" box). Every approve or reject shows a toast with Undo. Empty state: "All caught up".

## Settings

Grouped sections in the order a new student needs them: Canvas (status, link, Sync now, course matching) · Calendar subscription link · Quick add from your iPhone · Notifications · Saved colors · Time zone · Sign out.

## Kept, moved, removed

- **Removed from screen:** the always-visible quick-add bar, the six visibility checkboxes, "+ Event / + Coursework" links, Sign out in the nav, the Archive link in the Classes header, the floating scratch-pad circle. Popover menus close on an outside tap without also triggering whatever was under the tap.
- **Moved:** visibility → filter menu; quick add → add sheet; Sign out → Settings; Archive → bottom of Classes; semester actions → the semester page (tap its name); Inbox "Reject all" and "Check Canvas now" → quiet buttons on the page (no menu); saving the Canvas link syncs right away.
- **Kept:** month as home, URL-based view/date, swipe, undo toasts, only-filled-fields popups, per-date class completion.
- **Later:** swipe approve/reject in the Inbox, dragging on touch screens, resizing blocks in the hour grid.

## Visual system

**Idea: a friendly pencil on good paper**, built from the logo (redesign of 2026-12-16; the full token table, motion rules and the color-scheme comparison are in `REDESIGN_PLAN.md` and `design/color-schemes/`). Cream paper, charcoal ink, and one pencil yellow that only fills things: the add button, primary buttons, today's date, the badge. Yellow against cream is 1.4 : 1, so yellow things carry the logo's charcoal outline, and active states also change weight or ink. Pink appears only when something is erased. Class colors (chosen by the user) carry everything else, as tints so text stays readable. Dark mode is graphite paper (`#252523`), not black.

**Type:** Atkinson Hyperlegible Next for everything you read (its digits and 1/l/I, 0/O are designed to be told apart). Headings and the wordmark use `ui-rounded` (SF Pro Rounded on Apple devices, echoing the rounded wordmark) and fall back to Atkinson 800 elsewhere. Sizes 12, 13, 15, 16, 17, 22 and 30 px; weights 400, 600 and 800.

**Shape:** radius follows hierarchy: 6 px chips, 10 px controls and inputs, 14 px cards, 22 px sheet tops.

**Motion** (all under 300 ms, only in answer to a tap, none with reduced motion): a hand-drawn pencil underline draws under the active view and tab; rings get a drawn charcoal tick when done; removed rows are wiped by a pink eraser band; a graphite squiggle draws itself while data loads (only after 300 ms); sheets slide up.
