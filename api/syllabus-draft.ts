import { authenticate } from '../server/auth.js';
import { handle, json, readJson } from '../server/http.js';
import { draftClass } from '../server/syllabus/class-draft.js';
import { classDraftRequestSchema } from '../shared/syllabus.js';

// POST { path, semesterId } after the browser uploaded a new class's syllabus to its drafts folder; returns the filled class form.
export const POST = handle(async (request) => {
  const { userId, db } = await authenticate(request);
  const { path, semesterId } = await readJson(request, classDraftRequestSchema);
  return json(await draftClass(db, userId, path, semesterId));
});
