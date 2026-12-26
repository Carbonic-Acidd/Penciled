---
name: bro
description: Re-explains Claude's previous reply in much simpler words, keeping every fact that matters while dropping jargon and detail. Use for /bro, "bro what", "explain that simpler", "I don't get it", "ELI5", "dumb it down", or when the user is clearly lost after a long or technical reply.
---

# Bro

Rewrite your last reply so it lands in one read. If $ARGUMENTS names a part ("/bro the RLS part"), explain only that part.

## Rules

- Lead with the point in one plain sentence: what it is, what happened, or what to do.
- Then at most 5 short bullets or 4 short sentences. Always shorter than the original.
- One idea per sentence, in everyday words. If a technical term has to stay, define it in a few words right where it appears.
- Prefer one concrete example from this codebase or the user's situation over an abstract explanation. Use an analogy only if it maps exactly; if it needs caveats, drop it.
- Keep every fact that matters. Drop detail, never truth. Don't add new information, run new tools, or change the recommendation.
- For code, say what it does in words. Show at most one short snippet, and only when the point is the code itself.
- If the original asked the user to do or decide something, end with it: "So: <action>."
- No preamble ("Sure!", "Simply put", "In other words"), no recap of the original, no closing question.
- Follow the unslop prose rules.

## Example

Original: "The 403 comes from the RLS policy on events, which checks auth.uid() = user_id, but the insert runs through the client before the session has loaded, so auth.uid() is null."

Bro:

The database blocked the save because it didn't know who you were yet.

- The database only lets you add an event if it belongs to you.
- The app tried to save before your login finished loading, so it looked like nobody was signed in.

So: wait for the session to load before saving.
