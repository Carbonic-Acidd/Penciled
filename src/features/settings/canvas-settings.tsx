import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';

type Status = { connected: boolean; usingFixtures: boolean };
type SyncResult = { connected: false } | { connected: true; newItems: number; changedItems: number; unmatchedCourses: number };

export function CanvasSettings() {
  const profile = useProfile();
  const [status, setStatus] = useState<Status | null>(null);
  const [feedUrl, setFeedUrl] = useState('');
  const [courses, setCourses] = useState<Tables<'canvas_courses'>[]>([]);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [s, c, k] = await Promise.all([
      api<Status>('/api/canvas-feed').catch(() => null),
      supabase.from('canvas_courses').select('*').order('name'),
      supabase.from('classes').select('id, name').order('name'),
    ]);
    setStatus(s);
    setCourses(c.data ?? []);
    setClasses(k.data ?? []);
  }, []);
  useEffect(() => void load(), [load]);

  async function run(fn: () => Promise<string>) {
    setBusy(true);
    setMessage('');
    try {
      setMessage(await fn());
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
      void load();
    }
  }

  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api('/api/canvas-feed', { url: feedUrl });
      setFeedUrl('');
      return 'Canvas connected. Press Sync now to check for assignments.';
    });
  };

  const syncNow = () =>
    run(async () => {
      const r = await api<SyncResult>('/api/canvas-sync', {});
      notifyDataChanged();
      if (!r.connected) return 'Canvas is not connected.';
      return `Synced: ${r.newItems} new, ${r.changedItems} changed (in the review list).${r.unmatchedCourses ? ` ${r.unmatchedCourses} course(s) need a class below.` : ''}`;
    });

  async function match(courseId: string, classId: string) {
    await supabase.from('canvas_courses').update({ class_id: classId || null }).eq('id', courseId);
    void load();
  }

  return (
    <section className="card" id="canvas">
      <h3>Canvas</h3>
      <p>
        {status?.connected ? 'Connected.' : status?.usingFixtures ? 'Not connected: using built-in sample data (local dev).' : 'Not connected.'}
        {profile?.last_canvas_sync_at && <span className="muted"> Last sync {new Date(profile.last_canvas_sync_at).toLocaleString()}.</span>}
      </p>
      <p className="muted">In Canvas, open <strong>Calendar</strong>, click <strong>Calendar Feed</strong> (bottom of the page) and copy the link. It doesn't expire. Keep it private: anyone with it can see your Canvas calendar. Mark work done here; the feed doesn't say what you've submitted.</p>
      <form onSubmit={save}>
        <label>
          Calendar Feed link
          <input type="password" autoComplete="off" placeholder={status?.connected ? 'Saved (hidden). Paste a new one to replace it.' : 'https://….instructure.com/feeds/calendars/user_….ics'} value={feedUrl} onChange={(e) => setFeedUrl(e.target.value)} />
        </label>
        <div className="actions">
          <button type="submit" disabled={busy || feedUrl.trim().length < 20}>Save link</button>
          {status?.connected && <button type="button" disabled={busy} onClick={() => run(async () => (await api('/api/canvas-feed', { url: null }), 'Disconnected.'))}>Disconnect</button>}
          <button type="button" disabled={busy} onClick={syncNow}>Sync now</button>
        </div>
      </form>
      {message && <p role="status">{message} {message.startsWith('Synced') && <Link to="/review">Open review list</Link>}</p>}
      {courses.length > 0 && (
        <>
          <h4>Courses → classes</h4>
          <p className="muted">Each Canvas course is matched once so its items get the class color. Unmatched courses are skipped.</p>
          {classes.length === 0 && (
            <p>
              To import a course, first add its class: go to <Link to="/classes">Classes</Link>, add a semester, then <strong>+ Class</strong>. Your classes will then show up in these lists.
            </p>
          )}
          {courses.map((c) => (
            <label key={c.id}>
              {c.name}
              <select value={c.class_id ?? ''} onChange={(e) => match(c.id, e.target.value)}>
                <option value="">Don't import</option>
                {classes.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            </label>
          ))}
        </>
      )}
    </section>
  );
}
