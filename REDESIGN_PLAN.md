# Penciled redesign plan

Branch `redesign`. Front end only: no schema, auth, API, Canvas, Gemini or env changes. Every capability stays.
Source of identity: `design/Polished Penciled Logo on Cream.png` (yellow pencil bent into a "p", pink eraser,
graphite squiggle, cream paper, rounded charcoal wordmark).

## 1. Audit

### Screens and routes

| Route | Screen | Notes |
|---|---|---|
| (signed out) | Login / create account | Only marketing-style surface |
| `/` (`?view=month|week|day&date=&open=`) | Calendar | Month (phone: grid + due soon + 7-day agenda; laptop: chip grid), week/day (phone agenda, laptop ≥1000 px hour grid), item sheet, add sheet, scratch pad, filter menu |
| `/classes` | Classes | Current semesters with class lists, add semester inline, link to archive |
| `/classes/new`, `/classes/:id/edit` | Class form | Meeting patterns, office hours, teacher, color |
| `/classes/:id` | Class page | Meetings, upcoming coursework, details, syllabus upload |
| `/semesters/:id` | Semester page | Edit name/dates, archive / unarchive |
| `/archive` | Past semesters | Unarchive |
| `/events/new`, `/events/:id` | Event form | Once/weekly, optional fields |
| `/coursework/new`, `/coursework/:id` | Coursework form | Kind, class, due, details, progress |
| `/review` | Inbox (review list) | Canvas + syllabus findings |
| `/settings` | Settings | Canvas, subscription link, quick-add key, notifications, colors, time zone, account |

Shared components: `Icon`, `Menu`, `Modal` (bottom sheet / dialog), `Toast`, `Field`, `ColorPicker`, `WeekdayPicker`.

### Every button: keep, merge, automate or remove

**Shell**
| Button | Decision | Reason |
|---|---|---|
| Tabs / sidebar links: Calendar, Classes, Inbox, Settings | Keep | Four destinations, always labelled; nothing else is navigation |
| Inbox badge | Keep | Only appears when something waits |
| Phone "+" (FAB) | Keep, restyle as the pencil button | The one way to add |
| Sidebar "Add anything (N)" | Keep | Same sheet, keyboard `N` |
| Scratch pad (calendar header icon / sidebar) | Keep | A feature, already autosaves |

**Calendar**
| Button | Decision | Reason |
|---|---|---|
| Month title (tap → today) | Merge into Today pill | A hidden second "today" button; the title becomes a plain heading |
| Today pill (shown when away) | Keep | The visible way back |
| Month / Week / Day | Keep, pencil-stroke underline | Core view switch |
| ‹ › | Keep | Gestures are never the only path |
| Filter (show/hide types) + "Show all" | Keep | Set-once, already tucked away |
| Day cell (phone selects, laptop day number opens day), "+N more" | Keep | Core navigation |
| Ring on due items (mark done) | Keep, hand-drawn check | One-tap completion is the core action |
| Chip / agenda row (open sheet) | Keep | |
| Swipe right on agenda row → done | Keep | Undo toast covers mistakes |
| Hour-grid drag | Keep | |
| Due soon ring / row | Keep | "What's due" is the app's job |

**Item sheet**
| Button | Decision | Reason |
|---|---|---|
| Mark done / Not done (primary) | Keep | |
| Open class (primary for classes) + Mark done (secondary) | Keep | Testers open the class far more |
| Edit | Keep | |
| Canvas | Keep | Only when there's a link |
| Undo add | Keep, eraser animation | Undo is a product rule |
| Close (×) | Keep | Visible close is required for a11y |

**Add sheet**
| Button | Decision | Reason |
|---|---|---|
| Mic, Add (↑) | Keep | |
| Event, Coursework (manual forms) | Keep | Needed for details the sentence can't carry |
| Toast "Added …" link + Undo | Keep | |

**Inbox**
| Button | Decision | Reason |
|---|---|---|
| Approve all (n) | Keep | One tap clears the list |
| "…" menu → Check Canvas now | Merge | Becomes a quiet "Check Canvas now" text button in the empty state / footer; a menu for one action is friction (sync is automatic anyway) |
| "…" menu → Reject all | Merge | Becomes a quiet text button next to Approve all (still confirms) |
| Approve / Reject / Approve anyway / Edit / Cancel edit | Keep | Each card needs a decision |
| Rejected card | Eraser animation | Makes the removal legible |
| Toast Undo | Keep | |

**Classes**
| Button | Decision | Reason |
|---|---|---|
| + Semester / Add semester / Cancel | Keep | |
| + Class (per semester) | Keep | |
| Semester "…" menu → Edit semester | Merge | The semester name becomes a link to its page |
| Semester "…" menu → Archive now | Merge | Already on the semester page; archiving is also automatic by end date |
| Past semesters row | Keep | |
| Class page: Edit (pencil icon), + Coursework, syllabus upload | Keep | |
| Semester page: Save, Archive now, Unarchive | Keep | |
| Archive page: Unarchive | Keep | |

**Forms (event, coursework, class)**
| Button | Decision | Reason |
|---|---|---|
| Cancel / Save (sticky bar) | Keep | |
| Once / Weekly, kind segmented controls | Keep | |
| "+ Location"-style add chips | Keep | Show only filled fields |
| Remove this time / office hours | Keep | |
| Delete … | Keep, eraser icon; still confirms | Delete can't be undone |

**Settings**
| Button | Decision | Reason |
|---|---|---|
| Save link (Canvas) | Automate the follow-up | Saving the link now syncs right away; the old "Press Sync now" step is gone |
| Sync now | Keep (quiet) | Useful after matching courses; sync is otherwise automatic |
| Disconnect | Keep | |
| "Where to find the link" | Keep | Open by default until connected |
| Course → class selects | Keep | |
| Create subscription link / quick-add key, Copy | Keep | Tokens are shown once |
| Turn on notifications | Keep | Browsers require a tap |
| Remove saved color | Keep, eraser animation | |
| Time zone select, Sign out | Keep | |

**Login**
| Button | Decision | Reason |
|---|---|---|
| Sign in / Create account, mode switch | Keep | |

Net: 4 buttons and 2 menus removed from screen (calendar title, Inbox "…" menu ×2 items, semester "…" menu ×2 items),
1 manual step automated (Sync after saving the Canvas link). No capability lost.

## 2. Design system: "a friendly pencil on good paper"

### Color (sampled from the logo)

| Logo | Hex |
|---|---|
| Cream paper | `#FCF8EC` |
| Pencil yellow | `#FCD056` |
| Eraser pink | `#F09A92` |
| Graphite | `#919191` |
| Charcoal ink | `#343434` |

Roles (CSS variables in `src/app/styles.css`, light / dark):

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | `#FCF8EC` | `#252523` | page |
| `--sheet` | `#FFFDF7` | `#2E2E2B` | surfaces, sheets, cells |
| `--sheet-2` | `#F5EFDF` | `#373733` | insets, hover |
| `--ink` | `#343434` | `#F3EEE1` | text |
| `--ink-soft` | `#5E5D58` | `#BDB8AB` | secondary text |
| `--ink-faint` | `#6F6D66` | `#A29D90` | tertiary text (still AA) |
| `--rule` | `#E9E2CF` | `#42413D` | hairlines |
| `--graphite` | `#919191` | `#8A8A86` | pencil strokes, loader (non-text) |
| `--accent` | `#FCD056` | `#FCD056` | fills only: primary, today, active, badge |
| `--on-accent` / `--outline` | `#343434` | `#2B2B2A` | text and outline on yellow |
| `--action` | `#7A5800` | `#FCD056` | text buttons and links (yellow family, AA) |
| `--eraser` | `#F09A92` | `#E98C84` | erase animation, delete hover fills |
| `--danger` | `#B3261E` | `#FF8F86` | destructive text |
| `--focus` | `#343434` | `#FCD056` | focus ring |

Rules: yellow is never text on cream. One accent (yellow) does the work; class colors carry identity as tints;
pink appears only when something is being erased.

### Type
- Body: Atkinson Hyperlegible Next (already self-hosted; built to tell 1/l/I and 0/O apart, which matters in a calendar).
- Display (month title, page titles, wordmark): `ui-rounded` (SF Pro Rounded on iPhone/Mac, echoing the rounded wordmark),
  falling back to Atkinson 800. No new font file.
- Scale (px): 12 · 13 · 15 · 16 · 17 · 22 · 30 (36 laptop month title). Weights 400 / 600 / 800. Sentence case, no all-caps labels.

### Space, shape, line
- Spacing steps 4 · 8 · 12 · 16 · 24 · 32.
- Radius by hierarchy: 6 chips · 10 controls · 14 cards · 22 sheet tops.
- The logo's bold charcoal outline is the tactile signature, used only on yellow things: the add button, primary buttons,
  today's date. They get a 2 px charcoal outline and a 2 px "sticker" drop that presses flat on tap.

### Signature interactions (all ≤ 280 ms, none under reduced motion)
- **Pencil underline**: the active view / tab gets a hand-drawn yellow stroke that draws left to right (clip-path, 220 ms).
- **Hand-drawn check**: rings get a charcoal tick drawn over them (stroke-dashoffset, 200 ms) when done.
- **Eraser swipe**: removed rows (rejected inbox items, undone adds, removed colors) get a pink band wiped across them, then collapse (260 ms).
- **Squiggle loader**: the logo's graphite squiggle draws itself while data loads; appears only after 300 ms so fast loads show nothing.
- Today's date sits on a hand-shaped yellow blob with a charcoal outline.

### Components (shared, `src/components/`)
`Icon` (2 px strokes), `CheckRing` (ring + drawn check), `Squiggle` (loader), `LogoMark` (pencil-p), `Modal`, `Menu`, `Toast`,
`Field`, `ColorPicker`, `WeekdayPicker`. Utility `erase(el)` in `src/lib/erase.ts`.

## 3. Work split

| Task | Owner | Files |
|---|---|---|
| Tokens, base, buttons, motion primitives, shared components | Orchestrator | `styles.css` base sections, `src/components/*`, `src/lib/erase.ts` |
| Icons + manifest | Subagent | `public/*`, `index.html`, `vite.config.ts` manifest, `scripts/make-icons.mjs`, `src/components/logo-mark.tsx` |
| Color exploration | Orchestrator | `design/color-schemes/` |
| Shell + calendar | Subagent | `src/app/app.tsx`, `src/features/calendar/*`, CSS shell + calendar sections |
| Inbox, quick add, scratch pad | Subagent | `src/features/review`, `quick-add`, `scratch-pad`, their CSS sections |
| Classes + forms | Subagent | `src/features/classes`, `coursework`, `events`, their CSS sections |
| Settings + login | Subagent | `src/features/settings`, `src/features/auth`, their CSS sections |
| E2E tests, reviewers, fixes | Orchestrator + subagents | `tests/e2e/*` |

## 4. Round 2 (2026-12-16, branch `redesign-2`)

Ethan's review of the first pass. Same rules as above, except one schema change he chose: the theme is saved on the
account (`profiles.theme`).

| Concern | Change |
|---|---|
| Dark mode only by system setting | Light / Dark switch in Settings, saved to `profiles.theme`, default light. Applied before first paint from a local copy so there is no flash. |
| Logo looks "overlaid" in dark mode | The mark's outline switched to graphite gray in dark mode. It is charcoal in every theme now, as in the logo. |
| Due soon keeps items marked done elsewhere | Marking done or not done anywhere tells every list (`notifyDataChanged`), so Due soon drops the item and gets it back. |
| Undo toast after Mark done is clutter | No toast for done / not done; the gray state is the feedback (screen readers still hear "Marked done"). Undo stays for automatic or easy-to-miss actions: quick add, Inbox decisions, drag to move. |
| Check rings next to items | Removed everywhere (calendar, agenda, Due soon, class page, item sheet). Mark done from the item sheet, or swipe a row on the phone. Gray + strike-through means done. |
| 11:59pm work spills into the next day | Coursework never crosses midnight: exams are cut at the end of their day; due items are a block at the bottom of the day. |
| Time inside titles | Month chips show only the name. Week/day blocks: bold name, time range on its own line (like the reference). |
| Month chips run into the next day | Chips clip with an ellipsis inside their cell. |
| Gray default color | Items with no color use pencil yellow; gray means done. |
| Due items as rings in week/day | Every item is a block: tinted fill, thick left edge in its color, name, then time. Taller hours so a 30-minute block shows both lines. |
| Red now line | Pencil-yellow line with the charcoal outline. |
| Overnight / multi-day events squeezed next to the date | Grid shows the full day (opens at the morning / now). An overnight event runs to the bottom of day 1 and continues at the top of day 2. Spans of 24 h or more sit in an "All day" row as one bar across the days. |
| "Class" in the add sheet | Removed (classes are added on the Classes page). |
| Class page | Everything about the class in one header card (meetings, location, teacher, office hours, syllabus). Below: Exams (exams and quizzes) and Assignments (everything else), to-do only; a To do / Done switch shows finished work. |
