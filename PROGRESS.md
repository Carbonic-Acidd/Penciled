# Progress

## How to run

```sh
npm install
npm run db:start      # local Supabase in Docker (first run pulls images)
cp .env.example .env  # then fill keys from `npx supabase status`
npm run dev           # http://localhost:5173
```

Checks: `npm run typecheck && npm run lint && npm test`.

## Milestones

- [x] **M0 Scaffold:** Vite + React + TS PWA, dev `/api/*` middleware (`api/health.ts`), ESLint, Vitest, Playwright config, local Supabase config.
