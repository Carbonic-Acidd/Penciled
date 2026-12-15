# Needs Ethan

Things only you can do. Everything here is stubbed so the app works without it.

- [ ] **Canvas token:** check whether Northeastern Canvas shows "+ New Access Token" under Account → Settings. Until then Canvas sync uses fixtures (`CANVAS_USE_FIXTURES=true`).
- [ ] **Cron secret on Vercel:** set `CRON_SECRET` in the Vercel project when deploying; Vercel sends it to `/api/cron/canvas-sync` automatically.
- [ ] **Web push for real:** generate production VAPID keys (`npx web-push generate-vapid-keys`), set `VITE_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a `mailto:` you're happy to share with push services) in Vercel, then swap the log sender in `server/push/sender.ts` for a web-push one (add the `web-push` package). Test on the iPhone after Add to Home Screen.
- [ ] **Name, logo and icons:** the app uses a placeholder "SA" SVG. iOS Home Screen icons look best as a 180×180 PNG (`apple-touch-icon`); add PNGs to `public/` and the manifest once the logo exists.
- [ ] **Gemini key (optional, to try AI parsing):** create a free key in Google AI Studio and set `GEMINI_API_KEY` in `.env`. The default model is `gemini-2.5-flash` (`GEMINI_MODEL`); check that it's still on the free tier, and switch the name if Google has moved on. Without a key everything uses the rule-based parsers. Remember the free tier may use submitted text to improve Google's products (PRD constraint).
- [ ] **Hosted Supabase when you deploy:** create a free project, then `npx supabase link` + `npx supabase db push`, and put its URL/keys in Vercel (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`). Also set a fresh `TOKEN_ENCRYPTION_KEY` and `APP_URL`, set `CANVAS_USE_FIXTURES=false`, and turn off public sign-ups or limit them to friends. Free Supabase projects pause after a week with no activity; the daily cron touches the database, which should keep it awake.
- [ ] **First Vercel deploy check:** server imports in `api/`, `server/`, `shared/` are extensionless (fine for Vite/Vitest). If Vercel's function bundler complains, that's the first thing to look at.
