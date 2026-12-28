import { useState, type ReactNode } from 'react';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { api } from '../../lib/api';
import { Link } from '../../lib/router';
import { CopyBlock } from './copy-block';
import { useTokenStatus } from './use-token-status';

/**
 * The prebuilt Penciled shortcut's iCloud link (public, not a secret). Until it's set, the page shows how to build the
 * shortcut by hand instead. See docs/ios-shortcut.md for how the shortcut is made.
 */
const SHORTCUT_URL: string = import.meta.env.VITE_SHORTCUT_URL ?? '';

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="card setting-card setup-step" aria-labelledby={`step-${n}`}>
      <h2 className="setup-step-title" id={`step-${n}`}><span className="setup-step-n" aria-hidden>{n}</span>{title}</h2>
      {children}
    </li>
  );
}

/**
 * Settings → Quick add from your iPhone → Manage: make the key, get the shortcut, put it on the Action button.
 * The key lives only in this page's state (only its hash is stored), so it's made here, where it's used.
 */
export function ShortcutSetupPage() {
  const { status, error: statusError, refresh } = useTokenStatus();
  const [issued, setIssued] = useState<{ token: string; url: string } | null>(null);
  const [error, setError] = useState('');
  const q = status?.quickAdd;

  async function makeKey() {
    if (q?.exists && !confirm('Make a new key? The shortcut stops working until you give it the new key.')) return;
    setError('');
    try {
      setIssued(await api<{ token: string; url: string }>('/api/tokens', { purpose: 'quick_add' }));
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!status && !statusError) return <Squiggle />;
  const address = issued?.url ?? `${location.origin}/api/quick-add`;
  const manual = (
    <ol className="setup-list">
      <li>In <strong>Shortcuts</strong>, tap <strong>+</strong> and name it <strong>Penciled</strong>.</li>
      <li>Add <strong>Dictate Text</strong> and set Stop Listening to <strong>After Pause</strong>.</li>
      <li>
        Add <strong>Get Contents of URL</strong> and paste this as its URL:
        <CopyBlock value={address} label="Address" />
      </li>
      <li>
        Tap the arrow on it and set Method to <strong>POST</strong>. Under Headers, tap <strong>Add new header</strong>:
        <ul className="setup-fields">
          <li>Key: <strong>Authorization</strong></li>
          <li>
            Text: the word <strong>Bearer</strong>, one space, then your key.
            {issued ? <> Copy it all here:<CopyBlock value={`Bearer ${issued.token}`} label="Authorization value" /></> : <> Make your key in step 1 to copy it ready-made.</>}
          </li>
        </ul>
      </li>
      <li>Under Request Body, choose <strong>JSON</strong>. Add a <strong>Text</strong> field, name it <strong>text</strong>, and set it to <strong>Dictated Text</strong>.</li>
      <li>Add <strong>Get Dictionary Value</strong> and set its Key to <strong>alert</strong>.</li>
      <li>Add <strong>If</strong> and set it to <strong>has any value</strong>. Inside it, put <strong>Show Notification</strong> with <strong>Dictionary Value</strong>. It tells you what happened when Penciled’s own notification can’t.</li>
    </ol>
  );

  return (
    <div className="page shortcut-setup" data-unsaved={issued ? true : undefined}>
      <Link to="/settings" className="back-link"><Icon name="left" size={18} />Settings</Link>
      <div className="page-head"><h1 className="page-title display">Quick add from your iPhone</h1></div>
      <p className="page-sub">Hold the Action button, say what to add, and it’s on your calendar.</p>
      {statusError && <p className="error" role="alert">{statusError}</p>}

      <ol className="setup-steps">
        <Step n={1} title="Make your key">
          {issued ? (
            <>
              <p className="setting-text">Copy it now. It’s shown only once.</p>
              <CopyBlock value={issued.token} label="Key" />
            </>
          ) : q?.exists ? (
            <>
              <p className="setting-text">You have a key. Lost it or new phone? Make a new one.</p>
              <button type="button" className="btn small" onClick={() => void makeKey()}>Make a new key</button>
            </>
          ) : (
            <>
              <p className="setting-text">First, make the key your shortcut uses.</p>
              <button type="button" className="btn primary" onClick={() => void makeKey()}>Make my key</button>
            </>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </Step>

        <Step n={2} title="Add the shortcut">
          {SHORTCUT_URL ? (
            <>
              <p className="setting-text">On your iPhone, open the Penciled shortcut, tap <strong>Set Up Shortcut</strong> and paste your key.</p>
              <a className="btn primary" href={SHORTCUT_URL} target="_blank" rel="noreferrer"><Icon name="external" size={18} />Get the Penciled shortcut</a>
              <details className="how-to">
                <summary>Build it yourself instead</summary>
                {manual}
              </details>
            </>
          ) : (
            <>
              <p className="setting-text">On your iPhone, in the Shortcuts app:</p>
              {manual}
            </>
          )}
        </Step>

        <Step n={3} title="Put it on the Action button">
          <p className="setting-text">Open <strong>Settings → Action Button</strong>, swipe to <strong>Shortcut</strong> and choose <strong>Penciled</strong>.</p>
          <p className="setting-text">No Action button? Use <strong>Settings → Accessibility → Touch → Back Tap → Double Tap → Penciled</strong>, or ask Siri: “Penciled”.</p>
        </Step>
      </ol>
    </div>
  );
}
