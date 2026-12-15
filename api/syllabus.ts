import { authenticate } from '../server/auth';
import { handle, json, readJson } from '../server/http';
import { processSyllabus } from '../server/syllabus/syllabus';
import { syllabusRequestSchema } from '../shared/syllabus';

// POST { classId, path } after the browser uploaded the PDF to the private syllabi bucket.
export const POST = handle(async (request) => {
  const { userId, db } = await authenticate(request);
  const { classId, path } = await readJson(request, syllabusRequestSchema);
  return json(await processSyllabus(db, userId, classId, path));
});
