import { z } from 'zod';
import { handle, HttpError, json, readJson } from '../server/http.js';
import { clearedCookie, renewSession, sessionCookie, signIn, signOut, signUp } from '../server/sessions.js';
import { authRequestSchema, type SignedInUser } from '../shared/auth.js';

function answer(user: SignedInUser | null, cookie?: string): Response {
  const response = json({ user });
  if (cookie) response.headers.append('Set-Cookie', cookie);
  return response;
}

export const GET = handle(async (request) => {
  const session = await renewSession(request);
  return session ? answer(session.user, sessionCookie(request, session.token)) : answer(null);
});

export const POST = handle(async (request) => {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(415, 'Body must be JSON');
  const parsed = authRequestSchema.safeParse(await readJson(request, z.json()));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0].message);
  const body = parsed.data;
  if (body.action === 'sign-out') {
    await signOut(request);
    return answer(null, clearedCookie(request));
  }
  const { user, token } = await (body.action === 'sign-in' ? signIn : signUp)(request, body.email, body.password);
  await signOut(request);
  return answer(user, sessionCookie(request, token));
});
