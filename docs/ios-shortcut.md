# Quick add from the iPhone action button

Adds an item, or marks one done, by voice without opening Penciled.

1. In Penciled, open **Settings → Quick add from anywhere → New quick-add token**. Copy the token.
2. On the iPhone, open **Shortcuts → +** and add these actions:
   1. **Dictate Text** (Stop Listening: After Pause).
   2. **Get Contents of URL**
      - URL: `https://penciledd.vercel.app/api/quick-add`
      - Method: **POST**
      - Headers: `Authorization` = `Bearer <your token>`
      - Request Body: **JSON**, one field `text` = *Dictated Text*
   3. Only if notifications are off in Penciled: **Get Dictionary Value** for key `summary` from *Contents of URL*, then **Show Notification** with *Dictionary Value*.
3. Name it "Penciled", then **Settings → Action Button → Shortcut → Penciled**.

Hold the action button and say "Generate club meeting Wednesday 7pm for an hour in Curry". The item is created right away. With notifications on (Settings → Turn on notifications), Penciled's push arrives as one short line ("Generate club meeting at Curry Wed 7–8pm"); tap it to open the item with Undo.

Coursework goes under the class it names, by code or a short name ("diff eq test Friday" starts at that day's class time; "statics homework due Thursday" is due 11:59pm). A sentence that says something is over marks it done instead: "diff eq class canceled Monday" marks that day's meeting done ("Marked done: MATH 2341 Mon").

If the sentence isn't a calendar request (gibberish, an accidental press), the call returns HTTP 422 with `{ "error": "…" }` and nothing is added. A "done" sentence that matches nothing also returns 422; one whose item is already done returns 409.

From a laptop or anywhere else, the same call works:

```sh
curl -X POST https://penciledd.vercel.app/api/quick-add \
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"text":"Dentist Friday 3pm for 30 minutes"}'
```

If the token leaks, make a new one in Settings; the old one stops working at once.
