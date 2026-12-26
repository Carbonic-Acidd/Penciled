import { authenticate } from '../server/auth.js';
import { handle, json, readJson } from '../server/http.js';
import { readPhoto } from '../server/photo/read-photo.js';
import { planQuickAdd, quickAdd, quickAddTest, typedNow } from '../server/quick-add/quick-add.js';
import { photoRequestSchema } from '../shared/photo.js';
import { isTestSentence, quickAddRequestSchema } from '../shared/quick-add.js';

async function draftFromPhoto(request: Request): Promise<Response> {
  const { userId, db } = await authenticate(request);
  const { image } = await readJson(request, photoRequestSchema);
  return json({ items: await readPhoto(db, userId, image) });
}

// POST { text } with a session JWT (in-app bar) or the user's quick-add token (iOS Shortcut, laptop).
// POST { text, typedAt } from the app's offline queue reads the sentence as of when it was typed.
// POST { text, preview: true } returns what would be added and writes nothing (rule parser only; the app no longer shows it, the planner tests use it).
// With a token, the sentence "test" is the Shortcut's connection check (Settings → Quick add from your iPhone): nothing is written.
export const POST = handle(async (request) => {
  if (new URL(request.url).searchParams.has('photo')) return draftFromPhoto(request);
  const { userId, db, viaToken } = await authenticate(request, 'quick_add');
  const { text, preview, typedAt, requestId } = await readJson(request, quickAddRequestSchema);
  if (viaToken && isTestSentence(text)) return json(await quickAddTest(userId));
  if (preview) return json(await planQuickAdd(db, userId, text, { rulesOnly: true }));
  // The in-app bar shows its own toast with Undo, so only token requests (Shortcut, laptop) get a push.
  return json(await quickAdd(db, userId, text, { push: viaToken, now: typedNow(typedAt), requestId }));
});
