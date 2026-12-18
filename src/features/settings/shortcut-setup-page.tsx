import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TEST_SUMMARY } from '../../../shared/quick-add';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { api } from '../../lib/api';
import { Link } from '../../lib/router';
import { CopyBlock } from './copy-block';
import { NotificationSettings } from './notification-settings';
import { quickAddStatusText, useTokenStatus } from './use-token-status';

/**
 * The prebuilt Penciled shortcut's iCloud link (public, not a secret). Until it's set, the page shows how to build the
 * shortcut by hand instead. See docs/ios-shortcut.md for how the shortcut is made.
 */
const SHORTCUT_URL: string = import.meta.env.VITE_SHORTCUT_URL ?? '';
/** While a key exists and the shortcut hasn't been heard from, check this often for its request, for up to 10 minutes. */
const POLL_MS = 4000;
const POLL_FOR_MS = 10 * 60_000;

type Test = { state: 'sending' } | { state: 'ok' | 'fail'; message: string };

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="card setting-card setup-step" aria-labelledby={`step-${n}`}>
      <h2 className="setup-step-title" id={`step-${n}`}><span className="setup-step-n" aria-hidden>{n}</span>{title}</h2>
      {children}
    </li>
  );
}

/**
 * Settings → Quick add from your iPhone → Set up: make the key, get the shortcut, put it on the Action button, check it.
 * The key lives only in this page's state (only its hash is stored), so it's made here, where it's used.
 */
export function ShortcutSetupPage() {
  const { status, error: statusError, refresh } = useTokenStatus();
  const [issued, setIssued] = useState<{ token: string; url: string } | null>(null);
  const [error, setError] = useState('');
  const [test, setTest] = useState<Test | null>(null);
  // The last-used time this page already explains (its own test, or what it found on opening). A newer one came from the shortcut.
  const known = useRef<string | null | undefined>(undefined);
  // Bumped when this page makes a key or sends its own test (at the start and again once `known` holds its stamp),
  // so a status check that overlapped either can't mistake this page's own request for the phone's.
  const testRun = useRef(0);
  const sending = useRef(false);
  const [heard, setHeard] = useState(false);
  // Making a key or sending a test starts the 10 minutes of checking over.
  const [pollFrom, setPollFrom] = useState(0);
  const q = status?.quickAdd;

  useEffect(() => {
    if (q && known.current === undefined) known.current = q.lastUsedAt;
  }, [q]);

  // Waiting for the phone: check now and then while the page is in view, until the shortcut's request shows up.
  // After 10 minutes it stops; coming back to the page checks once more.
  const waiting = !!q?.exists && !heard;
  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    const check = async () => {
      if (document.hidden || sending.current) return;
      const run = testRun.current;
      const next = await refresh();
      const used = next?.quickAdd.lastUsedAt;
      if (!sending.current && run === testRun.current && known.current !== undefined && used && used !== known.current) setHeard(true);
    };
    const timer = setInterval(() => (Date.now() - started > POLL_FOR_MS ? clearInterval(timer) : void check()), POLL_MS);
    document.addEventListener('visibilitychange', check);
    return () => (clearInterval(timer), document.removeEventListener('visibilitychange', check));
  }, [waiting, refresh, pollFrom]);

  async function makeKey() {
    if (q?.exists && !confirm('Make a new key? The shortcut stops working until you give it the new key.')) return;
    setError('');
    try {
      const made = await api<{ token: string; url: string }>('/api/tokens', { purpose: 'quick_add' });
      testRun.current++;
      known.current = null; // a new key starts unused
      setIssued(made);
      setTest(null);
      setHeard(false);
      setPollFrom((n) => n + 1);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /**
   * What the shortcut sends (the quick-add address, this key in the header, the sentence "test"); nothing is added.
   * Posted to this page's own origin, so it also works where the public address (APP_URL) is another origin.
   */
  async function sendTest() {
    if (!issued) return;
    const run = ++testRun.current;
    sending.current = true;
    setTest({ state: 'sending' });
    try {
      const res = await fetch(`${location.origin}/api/quick-add`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${issued.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'test' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Penciled answered ${res.status}.`);
      const next = await refresh();
      // Without a fresh status, forget what's known: the next status that loads becomes the baseline, never "heard".
      if (run === testRun.current) known.current = next ? next.quickAdd.lastUsedAt : undefined;
      testRun.current++; // a check that started during the test may have seen its stamp before `known` did
      setTest({ state: 'ok', message: body.summary ?? TEST_SUMMARY });
      setPollFrom((n) => n + 1);
    } catch (e) {
      setTest({ state: 'fail', message: `The test didn’t get through: ${(e as Error).message}` });
    } finally {
      sending.current = false;
    }
  }

  if (!status && !statusError) return <Squiggle />;
  const address = issued?.url ?? `${location.origin}/api/quick-add`;
  const manual = (
    <ol className="setup-list">
      <li>In <strong>Shortcuts</strong>, tap <strong>+</strong> and name the shortcut <strong>Penciled</strong>.</li>
      <li>Add <strong>Dictate Text</strong>. Set Stop Listening to <strong>After Pause</strong>.</li>
      <li>
        Add <strong>Get Contents of URL</strong> and paste this address:
        <CopyBlock value={address} label="Address" />
      </li>
      <li>
        Tap the arrow on it. Set Method to <strong>POST</strong>. Under Headers, add <strong>Authorization</strong> with this value:
        {issued ? <CopyBlock value={`Bearer ${issued.token}`} label="Authorization value" /> : <code>Bearer <em>your key from step 1</em></code>}
      </li>
      <li>Under Request Body, choose <strong>JSON</strong>, add a Text field named <strong>text</strong> and set it to <strong>Dictated Text</strong>.</li>
    </ol>
  );

  return (
    <div className="page shortcut-setup">
      <Link to="/settings" className="back-link"><Icon name="left" size={18} />Settings</Link>
      <div className="page-head"><h1 className="page-title display">Quick add from your iPhone</h1></div>
      <p className="page-sub">Hold the Action button, say “lunch with Sam Friday at noon”, and it’s on your calendar. It takes about two minutes.</p>
      {q && (
        <p className={`status-pill${q.lastUsedAt ? ' on' : ''}`} role="status">
          <span className={`status-dot${q.lastUsedAt ? ' on' : ''}`} aria-hidden />{quickAddStatusText(q)}
        </p>
      )}
      {statusError && <p className="error" role="alert">{statusError}</p>}

      <ol className="setup-steps">
        <Step n={1} title="Make your key">
          {issued ? (
            <>
              <p className="setting-text">This key lets the shortcut add to your calendar. It’s shown only here, so keep this page open until you’ve pasted it. If it ever leaks, make a new one.</p>
              <CopyBlock value={issued.token} label="Key" />
            </>
          ) : q?.exists ? (
            <>
              <p className="setting-text">
                You made a key {q.createdAt ? `on ${new Date(q.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : 'before'}. It’s shown only once, so to set up a new iPhone, or if you lost it, make a new one. The old one stops working.
              </p>
              <button type="button" className="btn small" onClick={() => void makeKey()}>Make a new key</button>
            </>
          ) : (
            <>
              <p className="setting-text">The shortcut uses a private key to add to your calendar.</p>
              <button type="button" className="btn primary" onClick={() => void makeKey()}>Make my key</button>
            </>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </Step>

        <Step n={2} title="Add the shortcut">
          {SHORTCUT_URL ? (
            <>
              <p className="setting-text">On your iPhone, open the Penciled shortcut and tap <strong>Set Up Shortcut</strong>. When it asks for your Penciled key, paste the key from step 1.</p>
              <a className="btn primary" href={SHORTCUT_URL} target="_blank" rel="noreferrer"><Icon name="external" size={18} />Get the Penciled shortcut</a>
              <details className="how-to">
                <summary>Build it yourself instead</summary>
                {manual}
              </details>
            </>
          ) : (
            <>
              <p className="setting-text">On your iPhone, build it in the Shortcuts app:</p>
              {manual}
            </>
          )}
        </Step>

        <Step n={3} title="Put it on the Action button">
          <p className="setting-text">Open <strong>Settings → Action Button</strong>, swipe to <strong>Shortcut</strong> and choose <strong>Penciled</strong>.</p>
          <p className="setting-text">No Action button? Use <strong>Settings → Accessibility → Touch → Back Tap → Double Tap → Penciled</strong>, or ask Siri: “Penciled”.</p>
        </Step>

        <Step n={4} title="Check it">
          {issued && (
            <div className="setup-test">
              <button type="button" className="btn small" disabled={test?.state === 'sending'} onClick={() => void sendTest()}>
                {test?.state === 'sending' ? 'Sending…' : 'Send a test'}
              </button>
              {test && test.state !== 'sending' && <p className={test.state === 'ok' ? 'form-status' : 'error'} role={test.state === 'ok' ? 'status' : 'alert'}>{test.message}</p>}
            </div>
          )}
          <p className="setting-text">Run the shortcut on your iPhone and say <strong>“test”</strong>. Nothing is added; this page shows when it gets through.</p>
          {heard && <p className="form-status setup-heard" role="status"><Icon name="check" size={18} />Your shortcut reached Penciled. You’re all set.</p>}
          <NotificationSettings />
        </Step>
      </ol>
    </div>
  );
}
