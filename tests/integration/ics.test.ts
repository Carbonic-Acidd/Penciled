import { describe, expect, it } from 'vitest';
import { GET } from '../../api/ics';
import { createServiceClient } from '../../server/supabase';
import { resetToken } from '../../server/tokens';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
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
    for (const e of once!) expect(ics.includes(`UID:event-${e.id}@penciled`)).toBe(!e.is_completed);
  });

  it('leaves out a class meeting taken by an exam, even a done one', async () => {
    const service = createServiceClient();
    // The next Monday: MATH 2331 meets Mon/Wed/Thu 10:30–11:35.
    let mon = addDays(todayIn('America/New_York'), 1);
    while (weekdayOf(mon) !== 1) mon = addDays(mon, 1);
    const { data: exam } = await service.from('coursework').insert({
      user_id: DEV_USER_ID, class_id: 'c0000000-0000-0000-0000-000000000002', kind: 'exam', title: 'ICS test midterm',
      due_at: zonedToUtc(mon, '10:30', 'America/New_York').toISOString(), duration_minutes: 65, is_completed: true, completed_at: new Date().toISOString(),
    }).select('id').single();
    try {
      const ics = (await (await get(await resetToken(service, DEV_USER_ID, 'ics'))).text()).replace(/\r\n /g, '');
      const math = ics.split('BEGIN:VEVENT').find((e) => e.includes('SUMMARY:MATH 2331'))!;
      expect(math).toMatch(new RegExp(`EXDATE;TZID=America/New_York:[^\\r]*${mon.replace(/-/g, '')}T103000`));
      expect(ics).not.toContain('ICS test midterm'); // done, so not in the feed itself
    } finally {
      await service.from('coursework').delete().eq('id', exam!.id);
    }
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
