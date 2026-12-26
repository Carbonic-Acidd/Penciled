import { z } from 'zod';
import { authenticate } from '../server/auth.js';
import { withinBudget } from '../server/budget.js';
import { fileLink, moveFile, ownerOfLink, readFile, removeFiles, savePart } from '../server/files.js';
import { errorResponse, handle, HttpError, json, readJson } from '../server/http.js';
import { processSyllabus } from '../server/syllabus/syllabus.js';
import { filePathSchema, MAX_PART_BYTES, MAX_PARTS, syllabusRequestSchema } from '../shared/syllabus.js';

const STREAM_CHUNK = 1024 * 1024;

const partSchema = z.object({ path: filePathSchema, part: z.coerce.number().int().min(0), parts: z.coerce.number().int().min(1).max(MAX_PARTS) })
  .refine((p) => p.part < p.parts, 'part is out of range');

function readParams<T extends z.ZodType>(request: Request, schema: T): z.infer<T> {
  const parsed = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0].message);
  return parsed.data;
}

function streamed(bytes: Uint8Array): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.subarray(at, (at += STREAM_CHUNK)));
    },
  });
}

export const POST = handle(async (request) => {
  const { userId, db } = await authenticate(request);
  const { classId, path, section } = await readJson(request, syllabusRequestSchema);
  return json(await processSyllabus(db, userId, classId, path, section));
});

export const PUT = handle(async (request) => {
  const { userId } = await authenticate(request);
  const params = readParams(request, partSchema);
  if (request.headers.get('content-type') !== 'application/pdf') throw new HttpError(415, 'Please choose a PDF.');
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_PART_BYTES) throw new HttpError(400, 'That part of the file is empty or too big.');
  await savePart(userId, { ...params, bytes });
  return json({ ok: true });
});

export const GET = handle(async (request) => {
  const params = new URL(request.url).searchParams;
  if (!params.has('signature')) {
    const { userId } = await authenticate(request);
    return json({ url: fileLink(userId, readParams(request, z.object({ path: filePathSchema })).path) });
  }
  const link = ownerOfLink(params);
  const bytes = link && (await withinBudget(`files ${link.userId}`, () => readFile(link.userId, link.path), (file) => file?.length ?? 0));
  if (!bytes) return errorResponse(404, 'This link has run out. Open the syllabus from its class again.');
  const name = link.path.slice(link.path.lastIndexOf('/') + 1).replace(/[^\w.-]+/g, '_');
  return new Response(streamed(bytes), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' },
  });
});

export const PATCH = handle(async (request) => {
  const { userId } = await authenticate(request);
  const { path, to } = readParams(request, z.object({ path: filePathSchema, to: filePathSchema }));
  await moveFile(userId, path, to);
  return json({ ok: true });
});

export const DELETE = handle(async (request) => {
  const { userId } = await authenticate(request);
  const paths = z.array(filePathSchema).min(1).max(200).safeParse(new URL(request.url).searchParams.getAll('path'));
  if (!paths.success) throw new HttpError(400, 'Which file?');
  await removeFiles(userId, paths.data);
  return json({ ok: true });
});
