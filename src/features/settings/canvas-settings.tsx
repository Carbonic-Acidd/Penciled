import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';

type Status = { connected: boolean; usingFixtures: boolean };
type SyncResult = { connected: false } | { connected: true; newItems: number; changedItems: number; unmatchedCourses: number };

/** "just now", "5 minutes ago", "3 hours ago", else a short date. */
function lastChecked(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' });
  if (minutes < 1) return 'just now';
  if (minutes < 60) return rtf.format(-minutes, 'minute');
  if (minutes < 24 * 60) return rtf.format(-Math.round(minutes / 60), 'hour');
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function CanvasSettings() {
  const profile = useProfile();
  const [status, setStatus] = useState<Status | null | undefined>(undefined);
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

  async function sync(): Promise<string> {
    const r = await api<SyncResult>('/api/canvas-sync', {});
    notifyDataChanged();
    if (!r.connected) return 'Canvas is not connected.';
    return `Synced: ${r.newItems} new, ${r.changedItems} changed.${r.unmatchedCourses ? ` ${r.unmatchedCourses} course${r.unmatchedCourses === 1 ? ' needs' : 's need'} a class below.` : ''}`;
  }

  // Saving the link syncs right away, so there's no separate "now press Sync now" step.
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api('/api/canvas-feed', { url: feedUrl });
      setFeedUrl('');
      try {
        return `Canvas connected. ${await sync()}`;
      } catch (err) {
        return `Canvas connected, but the first sync failed: ${(err as Error).message} Try Sync now.`;
      }
    });
  };

  const syncNow = () => run(sync);

  // Matching a course imports its work right away, so it shows up in the Inbox without a separate Sync now.
  const match = (courseId: string, classId: string) => run(async () => {
    const { error } = await supabase.from('canvas_courses').update({ class_id: classId || null }).eq('id', courseId);
    if (error) throw error;
    return classId ? sync() : 'Saved. This course won’t be imported.';
  });

  if (status === undefined) return <Squiggle />;
  const connected = !!status?.connected;
  return (
    <>
      <div className="status-line">
        <span className={`status-dot${connected ? ' on' : ''}`} aria-hidden />
        <span>{connected ? 'Connected' : 'Not connected'}</span>
        <span className="spacer" />
        <button type="button" className="text-button sync-button" disabled={busy} onClick={syncNow}><Icon name="sync" size={18} />Sync now</button>
      </div>
      {(profile?.last_canvas_sync_at || (!connected && status?.usingFixtures)) && (
        <p className="setting-text small">
          {profile?.last_canvas_sync_at && `Last checked ${lastChecked(profile.last_canvas_sync_at)}. `}
          {!connected && status?.usingFixtures && 'Using built-in sample data on this computer.'}
        </p>
      )}
      {message && (
        <p className="setting-text sync-note" role="status">
          {message} {message.includes('Synced') && <Link to="/review">Open Inbox</Link>}
        </p>
      )}
      <details className="how-to" open={!connected}>
        <summary>Where to find the link</summary>
        <p className="setting-text">
          In Canvas, open <strong>Calendar</strong>, choose <strong>Calendar Feed</strong> at the bottom of the page and copy the link. It doesn’t expire.
          Keep it private: anyone with it can see your Canvas calendar. Canvas doesn’t say what you’ve submitted, so mark work done here.
        </p>
      </details>
      <form className="form" onSubmit={save}>
        <label>
          Calendar Feed link
          <input type="password" name="canvas-feed" autoComplete="off" spellCheck={false}placeholder={connected ? 'Saved. Paste a new one to replace it.' : 'https://….instructure.com/feeds/calendars/user_….ics'} value={feedUrl} onChange={(e) => setFeedUrl(e.target.value)} />
        </label>
        <div className="actions">
          <button type="submit" className="btn primary small" disabled={busy || feedUrl.trim().length < 20}>Save link</button>
          {connected && (
            <button type="button" className="text-button danger" disabled={busy} onClick={() => run(async () => (await api('/api/canvas-feed', { url: null }), 'Disconnected.'))}>Disconnect</button>
          )}
        </div>
      </form>
      {courses.length > 0 && (
        <div className="course-matches">
          <h3 className="group-title">Courses and classes</h3>
          <p className="setting-text">Match each Canvas course to a class once so its work gets the class color. Courses set to “Don’t import” are skipped.</p>
          {classes.length === 0 && (
            <p className="setting-text">
              To import a course, add its class first: open <Link to="/classes">Classes</Link>, add a semester, then add the class. It will then show up in these lists.
            </p>
          )}
          {courses.map((c) => (
            <div key={c.id} className="course-match">
              <span>{c.name}</span>
              <select aria-label={`Class for ${c.name}`} value={c.class_id ?? ''} onChange={(e) => match(c.id, e.target.value)}>
                <option value="">Don’t import</option>
                {classes.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
