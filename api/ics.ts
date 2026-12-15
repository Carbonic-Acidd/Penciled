import { icsForUser } from '../server/ics/feed';
import { errorResponse, handle } from '../server/http';
import { createServiceClient } from '../server/supabase';
import { userIdForToken } from '../server/tokens';

// GET /api/ics?token=… — the private subscription feed. Reset the token in Settings if it leaks.
export const GET = handle(async (request) => {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  const service = createServiceClient();
  const userId = await userIdForToken(service, 'ics', token);
  if (!userId) return errorResponse(404, 'Unknown calendar');
  return new Response(await icsForUser(service, userId), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="stayahead.ics"',
      'Cache-Control': 'private, max-age=300',
    },
  });
});
