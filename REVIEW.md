# Review guide

Two failures matter most:
1. **A user sees or changes another user's data.** Check that every new table has RLS scoped to `app.user_id()` and explicit grants. Check that user data is only read through `userDb(userId)` or `asUser(userId, …)`, with the id from `authenticate`, and that `serverDb()` and `asServer` touch only the sign-in tables and `user_secrets`. Check that tokens and the Canvas feed link never reach the browser.
2. **An item lands on the wrong day or time.** Times are stored in UTC and shown in the user's timezone. Look for local-time `Date` math, date strings without a zone, midnight and 11:59pm edges, and daylight-saving changes in recurrence and ICS output.

Rules:
- Every claim needs a `file:line` as evidence. Leave out a claim you can't point to.
- Skip anything CI already checks: types, lint, unit, integration and e2e tests.
- At most five nits. Put real bugs first.
