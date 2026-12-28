# Quick add from the iPhone action button

Adds an item, or marks one done, by voice without opening Penciled.

## For students: set it up in the app

Open **Settings → Quick add from your iPhone → Manage** (`/settings/shortcut`). The page walks through three steps:

1. **Make your key.** The key is shown only on that page, right after it's made (only its hash is stored). Making a new one stops the old one at once.
2. **Add the shortcut.** When the shared Penciled shortcut is configured (`VITE_SHORTCUT_URL`), tap **Get the Penciled shortcut**, then **Set Up Shortcut**, and paste the key when it asks. Otherwise the page shows how to build it (below), with the address and the Authorization header value (the word Bearer, a space, the key) ready to copy.
3. **Put it on the Action button:** Settings → Action Button → Shortcut → Penciled. Without an Action button: Settings → Accessibility → Touch → Back Tap → Double Tap → Penciled, or ask Siri "Penciled".

To check it, run the shortcut and say **"test"**: Penciled answers without adding anything.

Hold the action button and say "Generate club meeting Wednesday 7pm for an hour in Curry". The item is created right away. With notifications on (Settings → Notifications → Turn on), Penciled's push arrives as one short line ("Generate club meeting at Curry Wed 7–8pm"); tap it to open the item with Undo. If it couldn't be added, the push says so and why, with the words it heard under it ("Failed: Didn't catch that." / "um").

## Build the shortcut by hand

On the iPhone, in **Shortcuts → +**, name it "Penciled" and add:

1. **Dictate Text** (Stop Listening: After Pause).
2. **Get Contents of URL**
   - URL: `https://penciledd.vercel.app/api/quick-add`
   - Method: **POST**
   - Headers: `Authorization` = `Bearer <your key>`
   - Request Body: **JSON**, one Text field `text` = *Dictated Text*
3. **Get Dictionary Value** for key `alert` from *Contents of URL*.
4. **If** *Dictionary Value* **has any value**, **Show Notification** with *Dictionary Value*.

Steps 3 and 4 cover what a push can't. Penciled sends `alert`, the line to show, only when no push reached an Apple device: the key is wrong or was replaced (so it can't tell whose phone to notify), notifications are off, or the push failed. A shortcut made before `alert` existed needs both steps added.

## The shared shortcut (maintainer, once)

A shortcut can only be shared from an iPhone, iPad or Mac: there's no API to create an iCloud shortcut link, and a `.shortcut` file must be signed with `shortcuts sign`, which runs only on macOS. So this step is done by hand, once:

1. Build the shortcut as above, but put a **Text** action first that holds the key, and set the header to `Bearer ` followed by that *Text* variable.
2. Shortcut details (ⓘ) → **Setup** → **Add New Question** → pick the Text action's text. Question: "Paste your Penciled key from Settings → Quick add from your iPhone." No default answer.
3. **Share → Copy iCloud Link**. Set it as `VITE_SHORTCUT_URL` in Vercel (Production) and redeploy. It's public, not a secret.

An iCloud link is a snapshot: after changing the shortcut, copy a new link and update `VITE_SHORTCUT_URL`. Until it's set, the setup page shows the build-it-yourself steps instead.

## What the server answers

Coursework goes under the class it names, by code or a short name ("diff eq test Friday" starts at that day's class time; "statics homework due Thursday" is due 11:59pm). A sentence that says something is over marks it done instead: "diff eq class canceled Monday" marks that day's meeting done ("Marked done: MATH 2341 Mon").

"test" (also "Testing.", "test Penciled") with a key is the connection check: it answers `200 { "action": "test", "summary": "Penciled is connected. Nothing was added." }`, writes nothing, and sends the same push a real add would. The in-app bar doesn't treat "test" specially.

If the sentence isn't a calendar request (gibberish, an accidental press), the call returns HTTP 422 with `{ "error": "…" }` and nothing is added. A "done" sentence that matches nothing also returns 422; one whose item is already done returns 409. A wrong or replaced key returns 401. Every failure with a working key is also pushed as "Failed: " and the reason; when that push can't reach an Apple device, the answer has the same line in `alert`.

From a laptop or anywhere else, the same call works:

```sh
curl -X POST https://penciledd.vercel.app/api/quick-add \
  -H "Authorization: Bearer <key>" -H "Content-Type: application/json" \
  -d '{"text":"Dentist Friday 3pm for 30 minutes"}'
```

If the key leaks, make a new one on the setup page; the old one stops working at once.
