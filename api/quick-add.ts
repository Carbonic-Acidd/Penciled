import { authenticate } from '../server/auth.js';
import { handle, json, readJson } from '../server/http.js';
import { planQuickAdd, quickAdd, typedNow } from '../server/quick-add/quick-add.js';
import { quickAddRequestSchema } from '../shared/quick-add.js';

// POST { text } with a session JWT (in-app bar) or the user's quick-add token (iOS Shortcut, laptop).
// POST { text, typedAt } from the app's offline queue reads the sentence as of when it was typed.
// POST { text, preview: true } returns what would be added and writes nothing (rule parser only; the app no longer shows it, the planner tests use it).
export const POST = handle(async (request) => {
  const { userId, db, viaToken } = await authenticate(request, 'quick_add');
  const { text, preview, typedAt } = await readJson(request, quickAddRequestSchema);
  if (preview) return json(await planQuickAdd(db, userId, text, { rulesOnly: true }));
  // The in-app bar shows its own toast with Undo, so only token requests (Shortcut, laptop) get a push.
  return json(await quickAdd(db, userId, text, { push: viaToken, now: typedNow(typedAt) }));
});
