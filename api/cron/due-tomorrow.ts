import { requireCronSecret } from '../../server/auth.js';
import { handle, json } from '../../server/http.js';
import { sendDueTomorrow } from '../../server/push/due-tomorrow.js';
import { createServiceClient } from '../../server/supabase.js';

export const GET = handle(async (request) => {
  requireCronSecret(request);
  return json(await sendDueTomorrow(createServiceClient()));
});
