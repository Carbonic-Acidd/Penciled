import { authenticate } from '../server/auth.js';
import { handle, json, readJson } from '../server/http.js';
import { quickAdd } from '../server/quick-add/quick-add.js';
import { quickAddRequestSchema } from '../shared/quick-add.js';

// POST { text } with a session JWT (in-app bar) or the user's quick-add token (iOS Shortcut, laptop).
export const POST = handle(async (request) => {
  const { userId, db } = await authenticate(request, 'quick_add');
  const { text } = await readJson(request, quickAddRequestSchema);
  return json(await quickAdd(db, userId, text));
});
