import { describe, expect, it } from 'vitest';
import { GET } from '../../api/ics';
import { createServiceClient } from '../../server/supabase';
import { resetToken } from '../../server/tokens';
import { DEV_USER_ID, supabaseUp } from './helpers';

const get = (token: string) => GET(new Request(`http://localhost/api/ics?token=${encodeURIComponent(token)}`));

describe.skipIf(!supabaseUp)('GET /api/ics', () => {
  it('serves the user’s calendar without completed items or other users’ data', async () => {
    const service = createServiceClient();
    const token = await resetToken(service, DEV_USER_ID, 'ics');
    const res = await get(token);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/calendar');
    const ics = (await res.text()).replace(/\r\n /g, '');
    expect(ics).toContain('SUMMARY:CS 3500 Object-Oriented Design');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,TH;');
    expect(ics).toContain('SUMMARY:Portfolio (ENGW 1111 First-Year Writing)'.replace('Portfolio', 'Due: Portfolio'));
    expect(ics).not.toContain('Other user private event');
    // Completed one-off events are left out; open ones are in (checked by id, whatever else is in the dev DB).
    const { data: once } = await service.from('events').select('id, is_completed').eq('user_id', DEV_USER_ID).eq('repeat', 'once');
    expect(once!.some((e) => e.is_completed)).toBe(true);
    for (const e of once!) expect(ics.includes(`UID:event-${e.id}@stayahead`)).toBe(!e.is_completed);
  });

  it('rejects unknown, quick-add and reset tokens', async () => {
    const service = createServiceClient();
    const old = await resetToken(service, DEV_USER_ID, 'ics');
    await resetToken(service, DEV_USER_ID, 'ics');
    expect((await get(old)).status).toBe(404);
    expect((await get('')).status).toBe(404);
    expect((await get(await resetToken(service, DEV_USER_ID, 'quick_add'))).status).toBe(404);
  });
});
