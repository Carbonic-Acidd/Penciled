import { describe, expect, it } from 'vitest';
import { createServiceClient } from '../../server/supabase';
import { readDeletion, undoDeletion } from '../../shared/delete-undo';
import { CS_3500_ID, DEV_USER_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

describe.skipIf(!supabaseUp)('undoing a delete', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const insertReview = async (values: { external_key: string; status?: string; coursework_id?: string; duplicate_of_coursework_id?: string }) =>
    (await service.from('review_items').insert({ user_id: DEV_USER_ID, class_id: CS_3500_ID, source: 'canvas', kind: values.coursework_id ? 'coursework_change' : 'coursework_new', payload: { title: 'Moved' }, ...values }).select('*').single().throwOnError()).data;

  it('puts a weekly event back exactly, with the weeks marked done', async () => {
    const { data: before } = await service.from('events').insert({
      user_id: DEV_USER_ID, title: 'Chess', starts_at: '2026-03-01T23:30:00Z', duration_minutes: 45, repeat: 'weekly', weekdays: [0, 2], repeat_until: '2026-12-20', timezone: 'Europe/London',
      color: '#112233', location: 'Room 4', notes: 'Bring a clock', link: 'https://example.com', source: 'quick_add', is_edited: true, is_completed: true, completed_at: '2026-03-02T00:00:00Z', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z',
    }).select('*').single().throwOnError();
    const marks = async () => (await service.from('occurrence_completions').select('*').eq('event_id', before.id).order('occurrence_date').throwOnError()).data;
    await service.from('occurrence_completions').insert(['2026-03-03', '2026-03-08'].map((occurrence_date) => ({ user_id: DEV_USER_ID, event_id: before.id, occurrence_date }))).throwOnError();
    const done = await marks();
    const user = await signIn('dev@penciled.local');

    const deletion = (await readDeletion(user, 'events', before.id))!;
    await user.from('events').delete().eq('id', before.id).throwOnError();
    expect(await marks()).toEqual([]);
    expect(await undoDeletion(user, deletion)).toBeNull();
    expect(await undoDeletion(user, deletion)).toBeNull();

    expect((await service.from('events').select('*').eq('id', before.id).single()).data).toEqual(before);
    expect(done).toHaveLength(2);
    expect(await marks()).toEqual(done);
  });

  it('puts Canvas coursework back exactly, with its Inbox items and the ones that called it a duplicate', async () => {
    const { data: before } = await service.from('coursework').insert({
      user_id: DEV_USER_ID, class_id: CS_3500_ID, kind: 'project', title: 'Essay', due_at: '2026-04-02T03:59:00Z', duration_minutes: 30, details: 'Two pages', progress: 40, is_completed: true, completed_at: '2026-04-01T00:00:00Z',
      source: 'canvas', is_edited: true, canvas_assignment_id: 990_001, canvas_url: 'https://canvas.example/1', canvas_fingerprint: 'abc', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z',
    }).select('*').single().throwOnError();
    const change = await insertReview({ external_key: 'canvas:990001', coursework_id: before.id });
    const lookalike = await insertReview({ external_key: 'syllabus:essay', duplicate_of_coursework_id: before.id });
    const removed = await insertReview({ external_key: 'syllabus:gone', duplicate_of_coursework_id: before.id });
    const row = async (table: 'coursework' | 'review_items', id: string) => (await service.from(table).select('*').eq('id', id).maybeSingle().throwOnError()).data;
    const user = await signIn('dev@penciled.local');

    const deletion = (await readDeletion(user, 'coursework', before.id))!;
    await user.from('coursework').delete().eq('id', before.id).throwOnError();
    await service.from('review_items').delete().eq('id', removed.id).throwOnError();
    expect(await row('review_items', change.id)).toBeNull();
    expect(await row('review_items', lookalike.id)).toMatchObject({ duplicate_of_coursework_id: null });
    expect(await undoDeletion(user, deletion)).toBeNull();

    expect(await row('coursework', before.id)).toEqual(before);
    expect(await row('review_items', change.id)).toEqual(change);
    expect(await row('review_items', lookalike.id)).toMatchObject({ duplicate_of_coursework_id: before.id });
    expect(await row('review_items', removed.id)).toBeNull();
  });

  it('reads and restores nothing of another user’s', async () => {
    const { data: theirs } = await service.from('events').insert({ user_id: OTHER_USER_ID, title: 'Private', starts_at: '2026-03-01T12:00:00Z' }).select('*').single().throwOnError();
    const [user, other] = await Promise.all([signIn('dev@penciled.local'), signIn('other@penciled.local')]);
    expect(await readDeletion(user, 'events', theirs.id)).toBeNull();

    const deletion = (await readDeletion(other, 'events', theirs.id))!;
    await service.from('events').delete().eq('id', theirs.id).throwOnError();
    expect(await undoDeletion(user, deletion)).not.toBeNull();
    expect((await service.from('events').select('id').eq('id', theirs.id).maybeSingle()).data).toBeNull();
  });
});
