import { authenticate } from '../server/auth';
import { handle, json, readJson } from '../server/http';
import { quickAdd } from '../server/quick-add/quick-add';
import { quickAddRequestSchema } from '../shared/quick-add';

// POST { text } with a session JWT (in-app bar) or the user's quick-add token (iOS Shortcut, laptop).
export const POST = handle(async (request) => {
  const { userId, db } = await authenticate(request, 'quick_add');
  const { text } = await readJson(request, quickAddRequestSchema);
  return json(await quickAdd(db, userId, text));
});
