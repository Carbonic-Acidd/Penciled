# Needs Ethan

Things only you can do. Everything here is stubbed so the app works without it.

- [ ] **Canvas token:** check whether Northeastern Canvas shows "+ New Access Token" under Account → Settings. Until then Canvas sync uses fixtures (`CANVAS_USE_FIXTURES=true`).
- [ ] **Cron secret on Vercel:** set `CRON_SECRET` in the Vercel project when deploying; Vercel sends it to `/api/cron/canvas-sync` automatically.
- [ ] **Web push for real:** generate production VAPID keys (`npx web-push generate-vapid-keys`), set `VITE_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a `mailto:` you're happy to share with push services) in Vercel, then swap the log sender in `server/push/sender.ts` for a web-push one (add the `web-push` package). Test on the iPhone after Add to Home Screen.
- [ ] **Name, logo and icons:** the app uses a placeholder "SA" SVG. iOS Home Screen icons look best as a 180×180 PNG (`apple-touch-icon`); add PNGs to `public/` and the manifest once the logo exists.
