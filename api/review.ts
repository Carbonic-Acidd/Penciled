import { authenticate } from '../server/auth.js';
import { handle, json, readJson } from '../server/http.js';
import { decideReviews } from '../server/review/apply.js';
import { reviewRequestSchema } from '../shared/review.js';

// POST { action: 'approve' | 'reject' | 'undo', ids, edits? } — one item or many at once. Undo puts decided items back to pending.
export const POST = handle(async (request) => {
  const { userId, db } = await authenticate(request);
  const { action, ids, edits } = await readJson(request, reviewRequestSchema);
  return json(await decideReviews(db, userId, action, ids, edits));
});
