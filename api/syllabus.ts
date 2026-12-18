import { authenticate } from '../server/auth.js';
import { handle, json, readJson } from '../server/http.js';
import { processSyllabus } from '../server/syllabus/syllabus.js';
import { syllabusRequestSchema } from '../shared/syllabus.js';

// POST { classId, path, section? } after the browser uploaded the PDF to the private syllabi bucket. `section` is the
// section picked on the New class form, so only its exams and due dates come through.
export const POST = handle(async (request) => {
  const { userId, db } = await authenticate(request);
  const { classId, path, section } = await readJson(request, syllabusRequestSchema);
  return json(await processSyllabus(db, userId, classId, path, section));
});
