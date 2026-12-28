import { authenticate, type Auth } from '../server/auth.js';
import { handle, HttpError, json, readJson } from '../server/http.js';
import { readPhoto } from '../server/photo/read-photo.js';
import { answerFailure } from '../server/quick-add/failure.js';
import { planQuickAdd, quickAdd, quickAddTest, typedNow } from '../server/quick-add/quick-add.js';
import { photoRequestSchema } from '../shared/photo.js';
import { answerText, isTestSentence, quickAddRequestSchema } from '../shared/quick-add.js';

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
  let auth: Auth | undefined;
  let heard = '';
  try {
    auth = await authenticate(request, 'quick_add');
    const { userId, db, viaToken } = auth;
    const { text, preview, typedAt, requestId, answers } = await readJson(request, quickAddRequestSchema);
    heard = text;
    if (viaToken && isTestSentence(text)) return json(await quickAddTest(userId));
    if (preview) return json(await planQuickAdd(db, userId, text, { rulesOnly: true }));
    const reply = await quickAdd(db, userId, text, { push: viaToken, now: typedNow(typedAt), requestId });
    if (reply.action === 'answer' && !viaToken && !answers) throw new HttpError(422, answerText(reply));
    return json(reply);
  } catch (err) {
    if (auth && !auth.viaToken) throw err;
    return answerFailure(err, auth?.userId, heard);
  }
});
