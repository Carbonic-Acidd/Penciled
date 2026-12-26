import { userDb } from '../server/db.js';
import { icsForUser } from '../server/ics/feed.js';
import { errorResponse, handle } from '../server/http.js';
import { userIdForToken } from '../server/tokens.js';

// GET /api/ics?token=… — the private subscription feed. Reset the token in Settings if it leaks.
export const GET = handle(async (request) => {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  const userId = await userIdForToken('ics', token);
  if (!userId) return errorResponse(404, 'Unknown calendar');
  return new Response(await icsForUser(userDb(userId), userId), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="penciled.ics"',
      'Cache-Control': 'private, max-age=300',
    },
  });
});
