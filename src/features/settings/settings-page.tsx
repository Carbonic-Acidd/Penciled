import { navigate } from '../../lib/router';
import { useEffect, useState } from 'react';
import { CanvasSettings } from './canvas-settings';
import { NotificationSettings } from './notification-settings';
import { Squiggle } from '../../components/squiggle';
import { api } from '../../lib/api';
import { erase } from '../../lib/erase';
import { supabase } from '../../lib/supabase';
import { updateProfile, useProfile } from '../../lib/use-profile';
import { useSavedColors } from '../../lib/use-saved-colors';

const zones = Intl.supportedValuesOf('timeZone');
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** "America/New_York (Eastern Time)"; only for the few suggested zones, so the long list stays fast. */
function zoneLabel(zone: string) {
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longGeneric' }).formatToParts().find((p) => p.type === 'timeZoneName')?.value;
    return name && name !== zone ? `${zone} (${name})` : zone;
  } catch {
    return zone;
  }
}

/** A secret value in a box with a Copy button that says "Copied" for a moment. */
function CopyBlock({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy(button: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard blocked: select the text so a long-press or Ctrl+C still works.
      getSelection()?.selectAllChildren(button.previousElementSibling!);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  return (
    <div className="copy-block">
      <span className="secret" translate="no">{value}</span>
      <button type="button" className={`btn small copy-button${copied ? ' copied' : ''}`} onClick={(e) => void copy(e.currentTarget)}>
        {copied && (
          <svg className="copy-tick" viewBox="0 0 24 24" aria-hidden>
            <path d="M5 13.5l4.2 4.3L20 5.5" pathLength={30} />
          </svg>
        )}
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  );
}

/** Create a per-purpose token; the new value is shown once (only its hash is stored). */
function TokenReset({ purpose, label, help }: { purpose: 'quick_add' | 'ics'; label: string; help: string }) {
  const [issued, setIssued] = useState<{ token: string; url: string } | null>(null);
  const [error, setError] = useState('');
  async function reset() {
    if (!confirm(`Create a new ${label}? Any ${label} you made before stops working.`)) return;
    try {
      setIssued(await api('/api/tokens', { purpose }));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <p className="setting-text">{help}</p>
      {issued ? (
        <>
          <p className="setting-text"><strong>Copy it now.</strong> It won’t be shown again.</p>
          {purpose === 'ics' ? (
            <>
              <CopyBlock value={issued.url} />
              <p className="setting-text">
                <a href={issued.url.replace(/^https?:/, 'webcal:')}>Subscribe in Apple Calendar</a>. In Google Calendar, choose Other calendars, then + and From URL, and paste the link.
              </p>
            </>
          ) : (
            <>
              <p className="setting-text">Use this with the Penciled shortcut on your iPhone (setup steps in the shortcut guide).</p>
              <div className="label">Address<CopyBlock value={issued.url} /></div>
              <div className="label">Key<CopyBlock value={issued.token} /></div>
            </>
          )}
        </>
      ) : (
        <button type="button" className="btn" onClick={reset}>Create {label}</button>
      )}
      {error && <p className="error">{error}</p>}
    </>
  );
}

export function SettingsPage() {
  const profile = useProfile();
  const { colors, remove } = useSavedColors();
  const [email, setEmail] = useState('');
  const [themeError, setThemeError] = useState('');
  function setTheme(theme: 'light' | 'dark') {
    setThemeError('');
    // updateProfile applies it right away; a failed save leaves it on here and says so.
    updateProfile({ theme }).catch(() => setThemeError('Couldn’t save this to your account, so it only applies here for now. Try again later.'));
  }
  useEffect(() => void supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? '')), []);
  async function removeColor(id: string, row: Element | null) {
    await erase(row);
    // remove() reloads the list but doesn't throw; if the delete failed the row is still mounted, so bring it back
    // (on the next frame, after React has unmounted it on success).
    await remove(id).finally(() => requestAnimationFrame(() => row?.isConnected && row.classList.remove('erasing')));
  }

  if (!profile) return <Squiggle />;
  return (
    <div className="page settings">
      <div className="page-head"><h1 className="page-title">Settings</h1></div>
      <section className="section" id="canvas">
        <div className="section-head"><h2 className="section-title">Canvas</h2></div>
        <div className="card"><CanvasSettings /></div>
      </section>
      <section className="section" id="ics">
        <div className="section-head"><h2 className="section-title">Calendar subscription</h2></div>
        <div className="card">
          <TokenReset
            purpose="ics"
            label="subscription link"
            help="A private link that Apple Calendar, Google Calendar and others can subscribe to. It has your classes, coursework and events, and leaves out finished items. If it ever leaks, create a new one."
          />
        </div>
      </section>
      <section className="section" id="quick-add">
        <div className="section-head"><h2 className="section-title">Quick add from your phone</h2></div>
        <div className="card">
          <TokenReset purpose="quick_add" label="quick-add key" help="Add things by typing or speaking a sentence on your iPhone, without opening the app." />
        </div>
      </section>
      <section className="section" id="notifications">
        <div className="section-head"><h2 className="section-title">Notifications</h2></div>
        <div className="card"><NotificationSettings /></div>
      </section>
      <section className="section">
        <div className="section-head"><h2 className="section-title">Saved colors</h2></div>
        {colors.length ? (
          <ul className="list">
            {colors.map((c) => (
              <li key={c.id} className="row">
                <span className="color-dot" style={{ ['--c' as string]: c.hex }} />
                <span className="row-main row-title">{c.name}</span>
                <button type="button" className="text-button danger" aria-label={`Remove ${c.name}`} onClick={(e) => void removeColor(c.id, e.currentTarget.closest('li'))}>Remove</button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="card"><p className="setting-text" style={{ margin: 0 }}>Save a color from any color picker with “Save this color…”.</p></div>
        )}
      </section>
      <section className="section">
        <div className="section-head"><h2 className="section-title">Time zone</h2></div>
        <div className="card">
          <select aria-label="Time zone" value={profile.timezone} onChange={(e) => void updateProfile({ timezone: e.target.value })}>
            <optgroup label="Suggested">
              {[...new Set([profile.timezone, deviceZone])].map((z) => <option key={z} value={z}>{zoneLabel(z)}</option>)}
            </optgroup>
            <optgroup label="All time zones">
              {zones.map((z) => <option key={z}>{z}</option>)}
            </optgroup>
          </select>
        </div>
      </section>
      <section className="section">
        <div className="section-head"><h2 className="section-title">Appearance</h2></div>
        <div className="card">
          <div className="seg full" role="group" aria-label="Appearance">
            {(['light', 'dark'] as const).map((t) => (
              <button key={t} type="button" aria-pressed={(profile.theme ?? document.documentElement.dataset.theme ?? 'light') === t} onClick={() => setTheme(t)}>{t === 'light' ? 'Light' : 'Dark'}</button>
            ))}
          </div>
          {themeError && <p className="error" role="alert">{themeError}</p>}
        </div>
      </section>
      <section className="section">
        <div className="section-head"><h2 className="section-title">Account</h2></div>
        <div className="list">
          <div className="row">
            <span className="row-main">
              <span className="row-sub">Signed in as</span>
              <span className="row-title">{email}</span>
            </span>
            <button type="button" className="btn" onClick={() => (navigate('/', true), void supabase.auth.signOut())}>Sign out</button>
          </div>
        </div>
      </section>
    </div>
  );
}
