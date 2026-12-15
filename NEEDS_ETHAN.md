# Needs Ethan

Things only you can do. Everything here is stubbed so the app works without it.

- [ ] **Canvas token:** check whether Northeastern Canvas shows "+ New Access Token" under Account → Settings. Until then Canvas sync uses fixtures (`CANVAS_USE_FIXTURES=true`).
- [ ] **Cron secret on Vercel:** set `CRON_SECRET` in the Vercel project when deploying; Vercel sends it to `/api/cron/canvas-sync` automatically.
