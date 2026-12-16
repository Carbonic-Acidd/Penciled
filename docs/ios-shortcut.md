# Quick add from the iPhone action button

Adds an item by voice without opening StayAhead.

1. In StayAhead, open **Settings → Quick add from anywhere → New quick-add token**. Copy the token.
2. On the iPhone, open **Shortcuts → +** and add these actions:
   1. **Dictate Text** (Stop Listening: After Pause).
   2. **Get Contents of URL**
      - URL: `https://stayahead-two.vercel.app/api/quick-add`
      - Method: **POST**
      - Headers: `Authorization` = `Bearer <your token>`
      - Request Body: **JSON**, one field `text` = *Dictated Text*
   3. Only if notifications are off in StayAhead: **Get Dictionary Value** for key `summary` from *Contents of URL*, then **Show Notification**: `Added: ` + *Dictionary Value*.
3. Name it "StayAhead", then **Settings → Action Button → Shortcut → StayAhead**.

Hold the action button and say "Generate club meeting Wednesday 7pm for an hour in Curry". The item is created right away. With notifications on (Settings → Turn on notifications), StayAhead's push ("Added: …") arrives; tap it to open the item with Undo.

From a laptop or anywhere else, the same call works:

```sh
curl -X POST https://stayahead-two.vercel.app/api/quick-add \
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"text":"Dentist Friday 3pm for 30 minutes"}'
```

If the token leaks, make a new one in Settings; the old one stops working at once.
