import { authenticate } from '../server/auth';
import { handle, json, readJson } from '../server/http';
import { decideReviews } from '../server/review/apply';
import { reviewRequestSchema } from '../shared/review';

// POST { action: 'approve' | 'reject', ids, edits? } — one item or many at once.
export const POST = handle(async (request) => {
  const { userId, db } = await authenticate(request);
  const { action, ids, edits } = await readJson(request, reviewRequestSchema);
  return json(await decideReviews(db, userId, action, ids, edits));
});
