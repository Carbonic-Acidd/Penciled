import { authenticate } from '../server/auth.js';
import { handle, json, readJson } from '../server/http.js';
import { processSyllabus } from '../server/syllabus/syllabus.js';
import { syllabusRequestSchema } from '../shared/syllabus.js';

// POST { classId, path } after the browser uploaded the PDF to the private syllabi bucket.
export const POST = handle(async (request) => {
  const { userId, db } = await authenticate(request);
  const { classId, path } = await readJson(request, syllabusRequestSchema);
  return json(await processSyllabus(db, userId, classId, path));
});
