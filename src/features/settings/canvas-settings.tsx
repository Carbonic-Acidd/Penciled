import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { Icon } from '../../components/icon';
import { api } from '../../lib/api';
import { timeAgo } from '../../lib/format';
import { notifyDataChanged } from '../../lib/data-events';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';

type Status = { connected: boolean; usingFixtures: boolean; hint: string | null };
type SyncResult = { connected: false } | { connected: true; newItems: number; changedItems: number; unmatchedCourses: number };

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
  // After Cancel or Save the field closes; focus goes back to the saved-link box instead of dropping to the page.
  const savedBox = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!replacing && refocus.current && savedBox.current) {
      refocus.current = false;
      savedBox.current.focus();
    }
  });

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
      refocus.current = replacing;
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
    const { error } = await supabase.from('canvas_courses').update({ class_id: classId || null, is_skipped: !classId }).eq('id', courseId);
    if (error) throw error;
    notifyDataChanged(); // the Inbox counts courses not matched yet
    return classId ? sync() : 'Saved. This course won’t be imported.';
  });

  const status = data ? data.status : undefined;
  const courses = data?.courses ?? [];
  const classes = data?.classes ?? [];
  const connected = !!status?.connected;
  const sample = !connected && !!status?.usingFixtures; // local dev only: Sync now reads built-in sample items
  const imported = courses.filter((c) => c.class_id).length;
  const checkedAt = syncedAt ?? profile?.last_canvas_sync_at ?? null;
  const cancelEdit = () => (refocus.current = true, setReplacing(false), setFeedUrl(''));
  const disconnect = () => confirm('Disconnect Canvas? Work already imported stays on your calendar.')
    && run(async () => (await api('/api/canvas-feed', { url: null }), setReplacing(false), setFeedUrl(''), 'Disconnected.'));
  // Sync sits in the card's top-right corner, with when Canvas was last checked under it.
  const head = (
    <div className="card-head canvas-head">
      <h2 className="card-title">Canvas</h2>
      {status !== undefined && (
        <span className={`status-pill${connected ? ' on' : ''}`}><span className="status-dot" aria-hidden />{connected ? 'Connected' : 'Not connected'}</span>
      )}
      <span className="spacer" />
      {(connected || sample) && (
        <span className="canvas-sync">
          <button type="button" className="text-button sync-button" disabled={busy} onClick={syncNow}><Icon name="sync" size={18} />Sync now</button>
          {checkedAt && <span className="checked">Checked {timeAgo(checkedAt)}</span>}
        </span>
      )}
    </div>
  );
  if (status === undefined) return head;

  // The link field: always open when not connected; when connected, tapping the saved link opens it to change it.
  const linkForm = (
    <form className="feed-form" onSubmit={save}>
      <label className="feed-label" htmlFor="canvas-feed">{connected ? 'New Calendar Feed link' : 'Calendar Feed link'}</label>
      <div className="feed-form-row">
        <input id="canvas-feed" type="password" name="canvas-feed" autoComplete="off" spellCheck={false} autoFocus={replacing} placeholder="https://….instructure.com/feeds/calendars/user_….ics" value={feedUrl} onChange={(e) => setFeedUrl(e.target.value)} />
        <button type="submit" className="btn primary small" disabled={busy || feedUrl.trim().length < 20}>{connected ? 'Save' : 'Connect'}</button>
      </div>
      {replacing ? (
        <div className="feed-edit-actions">
          <button type="button" className="text-button" onClick={cancelEdit}>Cancel</button>
          <span className="spacer" />
          <button type="button" className="text-button danger" disabled={busy} onClick={disconnect}>Disconnect Canvas</button>
        </div>
      ) : (
        <p className="pref-sub feed-note">The link doesn’t expire. Keep it private: anyone with it can see your Canvas calendar.</p>
      )}
    </form>
  );
  // Sync results and errors: under the header when connected, under the link field when not (where Connect was pressed).
  const note = message && (
    <p className="setting-text sync-note" role="status">
      {message} {message.includes('Synced') && <Link to="/review">Open Inbox</Link>}
    </p>
  );
  return (
    <>
      {head}
      {sample && <p className="setting-text small">Using built-in sample data on this computer.</p>}
      {connected && note}
      {connected ? (
        <div className="canvas-block">
          {replacing ? linkForm : (
            <>
              <span className="feed-label" aria-hidden>Calendar Feed link</span>
              <button ref={savedBox} type="button" className="secret feed-saved" aria-label="Change Calendar Feed link" aria-describedby="canvas-feed-hint" disabled={busy} onClick={() => setReplacing(true)}>
                <span className="feed-hint" id="canvas-feed-hint" translate="no">{status?.hint ?? 'Saved'}</span>
                <Icon name="edit" size={16} />
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="canvas-block">
          <p className="setting-text">Bring in your assignments, quizzes and exams. New work waits in your Inbox until you approve it. Canvas doesn’t share what you’ve turned in, so mark work done here.</p>
          <ol className="canvas-steps">
            <li><span className="setup-step-n" aria-hidden>1</span><span>In Canvas, open <strong>Calendar</strong>.</span></li>
            <li><span className="setup-step-n" aria-hidden>2</span><span>At the bottom of the page, choose <strong>Calendar Feed</strong> and copy the link.</span></li>
            <li><span className="setup-step-n" aria-hidden>3</span><span>Paste it here.</span></li>
          </ol>
          {linkForm}
          {note}
        </div>
      )}
      {courses.length > 0 && (
        <details className="how-to course-matches">
          <summary>Courses and classes <span className="summary-note">{imported} of {courses.length} imported</span></summary>
          {classes.length === 0 && (
            <p className="setting-text">
              To import a course, add its class first: open <Link to="/classes">Classes</Link>, add a semester, then add the class. It will then show up in these lists.
            </p>
          )}
          {courses.map((c) => (
            <div key={c.id} className="course-match">
              <span className="course-name" translate="no">{c.name}</span>
              <select aria-label={`Class for ${c.name}`} value={c.class_id ?? (c.is_skipped ? '' : 'undecided')} onChange={(e) => match(c.id, e.target.value)}>
                {!c.class_id && !c.is_skipped && <option value="undecided" disabled>Not matched yet</option>}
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
