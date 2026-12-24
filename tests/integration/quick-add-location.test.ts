import { afterAll, describe, expect, it, vi } from 'vitest';
import { planQuickAdd } from '../../server/quick-add/quick-add';
import { createServiceClient } from '../../server/supabase';
import { zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, supabaseUp } from './helpers';

// Gemini's reply is set per test: it sometimes leaves the place in the title as well as in location.
const gemini = vi.hoisted(() => ({ reply: null as unknown }));
vi.mock('../../server/gemini', () => ({ geminiEnabled: () => true, geminiJson: async () => gemini.reply }));

const TZ = 'America/New_York';
const now = zonedToUtc('2026-12-15', '12:00', TZ); // a Tuesday
const reply = (title: string, location: string | null) =>
  ({ reading: 'Add a party.', assumptions: [], actions: [{ op: 'add_event', said: 'Party at nathans house friday 8pm', title, date: '2026-12-18', time: '20:00', location }] });

describe.skipIf(!supabaseUp)('quick add keeps the place out of the title', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const created: string[] = [];
  afterAll(async () => {
    if (created.length) await service.from('events').delete().in('id', created);
  });

  it('drops the place Gemini repeated in the title', async () => {
    gemini.reply = reply("Party at Nathan's house", "Nathan's house");
    const plan = await planQuickAdd(service, DEV_USER_ID, 'Party at nathans house friday 8pm', { now });
    expect(plan).toMatchObject({ action: 'add', title: 'Party', location: "Nathan's house" });
    expect(plan.summary).toBe("Party at Nathan's house Fri 8–9pm");
  });

  it('moves the place to location when Gemini left it only in the title', async () => {
    gemini.reply = reply("Party at Nathan's house", null);
    const plan = await planQuickAdd(service, DEV_USER_ID, 'Party at nathans house friday 8pm', { now });
    expect(plan).toMatchObject({ action: 'add', title: 'Party', location: "Nathan's house" });
  });

  it('drops a place a past event brings back as a learned location', async () => {
    const { data, error } = await service.from('events')
      .insert({ user_id: DEV_USER_ID, title: "Party at Nathan's house", location: "Nathan's house", starts_at: '2026-12-05T01:00:00Z', duration_minutes: 120 })
      .select('id').single();
    if (error) throw error;
    created.push(data.id);
    gemini.reply = reply("Party at Nathan's house", null);
    const plan = await planQuickAdd(service, DEV_USER_ID, "Nathan's house party friday 8pm", { now });
    expect(plan).toMatchObject({ action: 'add', title: 'Party', location: "Nathan's house" });
  });
});
