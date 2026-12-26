import { authenticate } from '../server/auth.js';
import { handle, json, readJson } from '../server/http.js';
import { readPhoto } from '../server/photo/read-photo.js';
import { photoRequestSchema } from '../shared/photo.js';

export const POST = handle(async (request) => {
  const { userId, db } = await authenticate(request);
  const { image } = await readJson(request, photoRequestSchema);
  return json({ items: await readPhoto(db, userId, image) });
});
