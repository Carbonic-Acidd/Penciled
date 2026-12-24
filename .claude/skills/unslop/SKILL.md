---
name: unslop
description: Removes every comment from code and cuts AI tells from writing, adding a human voice. Use on every code change before it is committed, and on every piece of prose written for the user or the repo, including PR bodies, commit messages, docs and explanations.
---

# Unslop

Two jobs. Code ships with no comments. Prose loses its AI patterns and gains a human voice.

## Code: no comments

Code ships with zero comments: no line or block comments, JSDoc, commented-out code, TODOs or section banners, in source or tests.

- If a comment was carrying meaning, move it into the code: a clearer name, an extracted function, a named constant, a better test name.
- Tool directives (a shebang, a lint or type-check directive) aren't comments, but don't add new ones. See typescript-best-practices.
- Only change lines this branch added or changed. Leave comments in untouched code alone.

Check before every commit. No output means clean:

`node scripts/new-comments.mjs`: it lists comments added in `src`, `server`, `shared`, `api` and `tests` since origin/main, allowing only eslint-disable and @ts-expect-error lines.

Hits inside strings or URLs are fine. Remove the rest, then rerun typecheck and tests.

## Prose: process

1. Scan for the patterns below.
2. Rewrite. Preserve meaning, match the intended tone.
3. Add voice (next section) where the format allows.
4. Self-audit: ask "what makes this obviously AI generated?" and fix the remaining tells.

## Adding voice

Removing patterns is half the job. Sterile, voiceless writing is just as obvious.

- Have opinions. React to facts instead of neutrally listing pros and cons.
- Vary rhythm. Short sentences. Then longer ones that take their time. Mix it up.
- Acknowledge complexity. "Impressive but also kind of unsettling" beats "impressive."
- Use "I" when it fits. First person isn't unprofessional.
- Let some mess in. Perfect structure feels algorithmic.
- Be specific. Not "this is concerning" but "there's something unsettling about agents churning away at 3am."

PR bodies, commit messages and other fixed-format text skip this section. Follow their format and stay plain and specific.

## Patterns to detect and fix

### Content

- Significance inflation. "pivotal moment", "testament to", "evolving landscape", "setting the stage for", "indelible mark", "deeply rooted". Cut the puffery and state what happened.
- Notability name-dropping. Listing sources without context. Pick one and say what it said.
- Superficial -ing phrases. "highlighting...", "ensuring...", "reflecting...", "showcasing...", "fostering...". Delete, or expand with real specifics.
- Promotional language. "nestled", "vibrant", "breathtaking", "groundbreaking", "renowned", "stunning", "must-visit". Use neutral descriptions.
- Vague attributions. "Experts believe", "Industry reports suggest", "Some critics argue". Name the source or delete.
- Formulaic challenges. "Despite challenges... continues to thrive." Replace with specific facts.

### Language

- AI vocabulary. Additionally, crucial, delve, enduring, enhance, fostering, garner, interplay, intricate, landscape (abstract), pivotal, showcase, tapestry (abstract), testament, underscore, vibrant. Use plain words.
- Copula avoidance. "serves as", "stands as", "boasts", "features". Say "is" or "has".
- Negative parallelisms. "It's not just X, it's Y." State the point directly.
- Rule of three. Forcing ideas into groups of three. Use the natural number.
- Synonym cycling. Protagonist, main character, central figure, hero in one paragraph. Pick one and repeat it.
- False ranges. "from X to Y" where X and Y aren't on a meaningful scale. List the topics directly.

### Style

- Em dashes. Avoid them entirely. Use periods or commas only: no parentheses, en dashes or hyphen-as-dash substitutes. If a thought needs separation, end the sentence or use a comma.
- Colon overuse. Colons are fine before a list or example, not as mid-sentence connectors. Let the point stand on its own without comparison framing.
- Boldface overuse. Don't bold every proper noun or acronym.
- Inline-header lists. A bold label and colon that restates the line ("Performance: Performance improved...") becomes prose. A bold lead-in that ends in a period, names the item and is followed by genuinely new detail is fine.
- Title case headings. Use sentence case.
- Decorative emojis. Remove from headings and bullets.
- Curly quotes. Use straight quotes.

### Communication artifacts

- Chatbot phrases. "I hope this helps!", "Let me know if...", "Of course!", "Certainly!", "Found the smoking gun!" Remove.
- Cutoff disclaimers. "While specific details are limited..." Find sources or remove.
- Sycophantic tone. "Great question! You're absolutely right!" Respond directly.

### Filler

- Filler phrases. "In order to" becomes "To". "Due to the fact that" becomes "Because". "It is important to note that" gets deleted.
- Excessive hedging. "could potentially possibly be argued that it might" becomes "may".
- Generic conclusions. "The future looks bright." State specific plans or facts.

### Jargon

- Abstract metaphor nouns: substrate, wedge, vector, locus, vantage, nexus, primitive (as a noun), harness (as a metaphor), surface (as in "API surface"), bedrock, scaffolding (as a metaphor), modality, paradigm, gold-plating. Pick the concrete word. "Substrate" becomes "base". "Wedge in" becomes "add". "Gold-plating" becomes "more than the job needs".

## Plain speech

- Say the concrete thing. Don't describe how something feels; name the mechanism or a number. "SQL you can read" names a feeling; ".toSQL() returns the exact string sent to the database" names the mechanism. If a sentence can't be restated as a concrete instruction, fact or number, cut it.
- One idea per sentence. If the reader has to backtrack, split the sentence or drop clauses.
- Active voice. "queries are validated" becomes "the compiler validates queries". Passive only when the actor is unknown or doesn't matter.
- Cut adverbs or use a stronger verb. "significantly improves" becomes the measured change.
- Prefer the plain word. Utilize and leverage become use, facilitate becomes help, numerous becomes many, in the event that becomes if.
