# Color schemes

Three schemes built from the logo's sampled colors (cream `#FCF8EC`, pencil `#FCD056`, eraser `#F09A92`,
graphite `#919191`, charcoal `#343434`), rendered on the main calendar with the same data. Each `.css` file is a block
of token overrides; `render.mjs` injects them into the running app and saves the screenshots
(`PLAYWRIGHT_BROWSERS_PATH=0 node design/color-schemes/render.mjs` with `npm run dev` and local Supabase running).

| | 1. True to the logo | 2. Soft pencil | 3. Bold yellow |
|---|---|---|---|
| Laptop | `1-logo-laptop.png` | `2-soft-laptop.png` | `3-bold-laptop.png` |
| Phone | `1-logo-phone.png` | `2-soft-phone.png` | `3-bold-phone.png` |
| Idea | Exact logo colors: cream paper, charcoal ink, pencil yellow only where something is active or primary | Greyer paper, dusty yellow, warm grey ink | Yellow-washed paper, saturated yellow header row, charcoal sidebar |
| Body text on paper | 11.7 : 1 | 9.9 : 1 | 15.1 : 1 |
| Secondary text | 6.2 : 1 | 5.3 : 1 | 8.3 : 1 |
| Faintest text on cards | 5.1 : 1 | 4.5 : 1 (just passes) | 6.8 : 1 |
| Text on yellow | 8.5 : 1 | 6.6 : 1 | 10.4 : 1 |
| Text buttons (`--action`) | 6.1 : 1 | 6.0 : 1 | 7.2 : 1 |
| Calm | Calm: the class colors carry the grid, yellow marks today and the active view | Calmest, but flat: the pencil turns mustard and the add button looks disabled | Loud: the yellow header row and charcoal sidebar compete with the class colors, other-month cells turn yellow |
| Fit to logo | Exact | Recognizable but washed out | A different brand: closer to a highlighter than a pencil |

All three pass WCAG AA for text. In all three, yellow against cream is only about 1.4 : 1, so yellow is never the only
signal: yellow things carry the logo's charcoal outline (add button, primary buttons, today), and active states also
change weight or ink color.

## Choice: 1, true to the logo

It is the only scheme where the app and the logo look like the same object, it keeps the most whitespace and the
least color competing with class colors, and it meets AA with margin (the faintest text is 5.1 : 1). Scheme 2's
contrast margin is thin and it drains the pencil of the warmth the brief asks for; scheme 3 is eye-catching but
overwhelming, which the brief rules out. Dark mode follows scheme 1 on graphite paper (`#252523`), not black.
Scheme 1 lives in the tokens at the top of `src/app/styles.css`; there is no in-app theme picker.

The screenshots were taken after the token foundation landed but before the screen-by-screen restyle, so they
compare palettes on the same layout, not the final screens.
