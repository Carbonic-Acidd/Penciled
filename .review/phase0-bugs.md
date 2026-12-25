# Phase 0 bugs

No confirmed bug. Every new RLS case passed: B can't read, change, delete, spoof, move or re-parent A's rows in any table, the signed-out client reads and writes nothing, and nobody can write `user_secrets`. Every 2027 DST and 11:59pm case in time, recurrence, build-items and build-ics passed with process TZ both UTC and America/New_York.

## Needs a decision (not pinned)

1. **ICS: 11:59pm coursework runs past midnight.** `server/ics/build-ics.ts:137` gives a due marker `DURATION:PT15M` and an exam its full length, so work due 23:59 ends at 00:14 (or 01:59 for a 2-hour exam) on the next day in the subscribed calendar. In the app, `src/features/calendar/build-items.ts:107-117` caps coursework at local midnight ("Coursework never runs past midnight"). Expected: the ICS event ends by local midnight. Observed: `DTSTART:20270315T035900Z` + `DURATION:PT15M` for work due 2027-03-14 23:59 EDT. The existing test `due items are short events at the due time` (`server/ics/build-ics.test.ts`) already pins PT15M for an 11:59pm item, so this may be on purpose. The new 11:59pm ICS test pins only DTSTART.
2. **ICS has no VTIMEZONE.** `server/ics/build-ics.ts:67-70` opens the calendar with no `VTIMEZONE`, yet lines 94 and 119 write `DTSTART;TZID=America/New_York` and `EXDATE;TZID=...`. RFC 5545 §3.2.19 requires one for each TZID. Google and Apple accept a bare IANA name; Outlook and stricter clients may fall back to floating or UTC time.

## Pinned, but odd (edge cases only)

3. A weekly meeting with a start time that doesn't exist (02:30 on 2027-03-14) starts at 03:30 EDT. In the app it ends at its wall end time, so a 02:30-04:00 meeting is 30 minutes that day (`shared/recurrence.ts:57-58`). The ICS feed uses a fixed `DURATION:PT90M` from the wall times (`server/ics/build-ics.ts:88`), so calendar clients show 03:30-05:00. A 01:30-02:30 meeting on 2027-11-07 runs 2 real hours in the app, and 1 hour in the ICS feed. The app and the feed disagree, but only for meetings in the 1-3am hour on a change day.
