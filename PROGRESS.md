# Progress

## How to run

```sh
npm install
npm run db:start      # local Supabase in Docker (first run pulls images)
cp .env.example .env  # then fill keys from `npx supabase status`
npm run db:reset      # apply migrations + seed
npm run dev           # http://localhost:5173, sign in as dev@stayahead.local / password123
```

Checks: `npm run typecheck && npm run lint && npm test`.

## Milestones

- [x] **M0 Scaffold:** Vite + React + TS PWA, dev `/api/*` middleware (`api/health.ts`), ESLint, Vitest, Playwright config, local Supabase config.
- [x] **M1 Schema + auth:** full schema (`supabase/migrations`), RLS on every table + composite FKs so rows can't reference another user's rows, private `syllabi` bucket with per-user folder policies, seed (2 users, a semester, 3 classes, coursework, events), generated types, email/password login. Integration test `tests/integration/rls.test.ts` proves user B can't read/change/delete user A's rows in any table or in storage.
