import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { Icon } from '../../components/icon';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';

type Status = { connected: boolean; usingFixtures: boolean; hint: string | null };
type SyncResult = { connected: false } | { connected: true; newItems: number; changedItems: number; unmatchedCourses: number };

/** "just now", "5 min ago", "3 hr ago", else a short date: short enough to sit beside Sync now. */
function lastChecked(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} hr ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

type Loaded = { status: Status | null; courses: Tables<'canvas_courses'>[]; classes: { id: string; name: string }[] };

// Loaded once when the app opens and kept, so Settings opens already filled in (the feed check is a server call).
let cached: Loaded | null = null;
let inflight: Promise<Loaded> | null = null;
let latest = 0;
function fetchCanvas(fresh = false): Promise<Loaded> {
  if (inflight && !fresh) return inflight;
  const mine = ++latest;
  inflight = (async () => {
    try {
      const [s, c, k] = await Promise.all([
        api<Status>('/api/canvas-feed').catch(() => null),
        supabase.from('canvas_courses').select('*').order('name'),
        supabase.from('classes').select('id, name').order('name'),
      ]);
      const loaded = { status: s, courses: c.data ?? [], classes: k.data ?? [] };
      if (mine === latest) cached = loaded;
      return loaded;
    } finally {
      if (mine === latest) inflight = null;
    }
  })();
  return inflight;
}
export function preloadCanvasSettings() {
  void fetchCanvas().catch(() => {});
}
supabase.auth.onAuthStateChange((event) => event === 'SIGNED_OUT' && (cached = null));

export function CanvasSettings() {
  const profile = useProfile();
  const [data, setData] = useState<Loaded | null>(cached);
  const [feedUrl, setFeedUrl] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [syncedAt, setSyncedAt] = useState<string | null>(null); // the profile's copy only refreshes on the next app load

  const load = useCallback(async (fresh = false) => setData(await fetchCanvas(fresh)), []);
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
      void load(true);
    }
  }

  async function sync(): Promise<string> {
    const r = await api<SyncResult>('/api/canvas-sync', {});
    setSyncedAt(new Date().toISOString());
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
      setReplacing(false);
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
    notifyDataChanged(); // the Inbox counts courses not matched yet
    return classId ? sync() : 'Saved. This course won’t be imported.';
  });

  const status = data ? data.status : undefined;
  const courses = data?.courses ?? [];
  const classes = data?.classes ?? [];
  const connected = !!status?.connected;
  const imported = courses.filter((c) => c.class_id).length;
  const head = (
    <div className="card-head">
      <h2 className="card-title">Canvas</h2>
      {status !== undefined && (
        <span className={`status-pill${connected ? ' on' : ''}`}><span className="status-dot" aria-hidden />{connected ? 'Connected' : 'Not connected'}</span>
      )}
      <span className="spacer" />
      <span className="canvas-sync">
        {(syncedAt ?? profile?.last_canvas_sync_at) && <span className="checked">Checked {lastChecked((syncedAt ?? profile!.last_canvas_sync_at)!)}</span>}
        <button type="button" className="text-button sync-button" disabled={busy || status === undefined} onClick={syncNow}><Icon name="sync" size={18} />Sync now</button>
      </span>
    </div>
  );
  if (status === undefined) return head;
  return (
    <>
      {head}
      {!connected && status?.usingFixtures && <p className="setting-text small">Using built-in sample data on this computer.</p>}
      {message && (
        <p className="setting-text sync-note" role="status">
          {message} {message.includes('Synced') && <Link to="/review">Open Inbox</Link>}
        </p>
      )}
      {connected && !replacing ? (
        <div className="feed-saved">
          <span className="field-label">Calendar Feed link</span>
          <div className="feed-saved-row">
            <span className="secret masked" translate="no">{status?.hint ?? 'Saved'}</span>
            <button type="button" className="btn small" disabled={busy} onClick={() => setReplacing(true)}>Replace</button>
            <button type="button" className="text-button danger" disabled={busy} onClick={() => confirm('Disconnect Canvas? Work already imported stays on your calendar.') && run(async () => (await api('/api/canvas-feed', { url: null }), 'Disconnected.'))}>Disconnect</button>
          </div>
        </div>
      ) : (
        <>
          <details className="how-to" open={!connected}>
            <summary>Where to find the link</summary>
            <p className="setting-text">
              In Canvas, open <strong>Calendar</strong>, choose <strong>Calendar Feed</strong> at the bottom of the page and copy the link. It doesn’t expire.
              Keep it private: anyone with it can see your Canvas calendar. Canvas doesn’t say what you’ve submitted, so mark work done here.
            </p>
          </details>
          <form className="form feed-form" onSubmit={save}>
            <label>
              {connected ? 'New Calendar Feed link' : 'Calendar Feed link'}
              <input type="password" name="canvas-feed" autoComplete="off" spellCheck={false} autoFocus={replacing} placeholder="https://….instructure.com/feeds/calendars/user_….ics" value={feedUrl} onChange={(e) => setFeedUrl(e.target.value)} />
            </label>
            <div className="actions">
              <button type="submit" className="btn primary small" disabled={busy || feedUrl.trim().length < 20}>Save link</button>
              {replacing && <button type="button" className="text-button" onClick={() => (setReplacing(false), setFeedUrl(''))}>Cancel</button>}
            </div>
          </form>
        </>
      )}
      {courses.length > 0 && (
        <details className="how-to course-matches">
          <summary>Courses and classes <span className="summary-note">{imported} of {courses.length} imported</span></summary>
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
        </details>
      )}
    </>
  );
}
