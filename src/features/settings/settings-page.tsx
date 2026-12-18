import { navigate } from '../../lib/router';
import { useEffect, useState } from 'react';
import { CanvasSettings } from './canvas-settings';
import { NotificationSettings } from './notification-settings';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { api } from '../../lib/api';
import { erase } from '../../lib/erase';
import { isOnline } from '../../lib/online';
import { signOut } from '../../lib/sign-out';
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

/** One row per token: what it's for and a Create button; the new value is shown once below (only its hash is stored). */
function TokenReset({ purpose, title, help, label }: { purpose: 'quick_add' | 'ics'; title: string; help: string; label: string }) {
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
    <div className="pref-item" id={purpose === 'ics' ? 'ics' : 'quick-add'}>
      <div className="pref-row">
        <span className="pref-label">
          <h3 className="pref-title">{title}</h3>
          <span className="pref-sub">{help}</span>
        </span>
        {!issued && <button type="button" className="btn small" onClick={reset}>Create {label}</button>}
      </div>
      {issued && (
        <div className="token-issued">
          <p className="setting-text"><strong>Copy it now.</strong> It won’t be shown again. If it ever leaks, come back and create a new one.</p>
          {purpose === 'ics' ? (
            <>
              <CopyBlock value={issued.url} />
              <p className="setting-text">
                <a href={issued.url.replace(/^https?:/, 'webcal:')}>Subscribe in Apple Calendar</a>. In Google Calendar, choose Other calendars, then + and From URL, and paste the link.
              </p>
            </>
          ) : (
            <>
              <p className="setting-text">Use these with the Penciled shortcut on your iPhone (setup steps in the shortcut guide).</p>
              <div className="label">Address<CopyBlock value={issued.url} /></div>
              <div className="label">Key<CopyBlock value={issued.token} /></div>
            </>
          )}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export function SettingsPage() {
  const profile = useProfile();
  const { colors, remove } = useSavedColors();
  const [email, setEmail] = useState('');
  const [themeError, setThemeError] = useState('');
  const [zoneError, setZoneError] = useState('');
  const failed = (e: Error) => (isOnline() ? 'Couldn’t save this. Check your connection and try again.' : e.message);
  function setTheme(theme: 'light' | 'dark') {
    setThemeError('');
    // updateProfile applies it right away; a failed save (or offline) puts it back and says so.
    updateProfile({ theme }).catch((e: Error) => setThemeError(failed(e)));
  }
  function setZone(timezone: string) {
    setZoneError('');
    updateProfile({ timezone }).catch((e: Error) => setZoneError(failed(e)));
  }
  // From the saved session, not the server, so it shows offline too.
  useEffect(() => void supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? '')), []);
  async function removeColor(id: string, row: Element | null) {
    await erase(row);
    // remove() reloads the list but doesn't throw; if the delete failed the row is still mounted, so bring it back
    // (on the next frame, after React has unmounted it on success).
    await remove(id).finally(() => requestAnimationFrame(() => row?.isConnected && row.classList.remove('erasing')));
  }

  if (!profile) return <Squiggle />;
  return (
    <div className="page wide settings">
      <div className="settings-bar">
        <h1 className="classes-bar-title display">Settings</h1>
        <span className="spacer" />
        <span className="signed-in" translate="no">{email}</span>
        <button type="button" className="btn small" onClick={() => void signOut().then((out) => out && navigate('/', true))}>Sign out</button>
      </div>
      <div className="settings-grid">
        <div className="settings-col">
          <section className="card setting-card" id="canvas"><CanvasSettings /></section>
          <section className="card setting-card">
            <div className="card-head"><h2 className="card-title">Other apps</h2></div>
            <TokenReset purpose="ics" title="Calendar subscription" label="subscription link" help="See your classes, coursework and events in Apple or Google Calendar. Finished items are left out." />
            <TokenReset purpose="quick_add" title="Quick add from your phone" label="quick-add key" help="Add things by typing or speaking a sentence on your iPhone, without opening the app." />
          </section>
        </div>
        <section className="card setting-card">
          <div className="card-head"><h2 className="card-title">Preferences</h2></div>
          <div className="pref-row">
            <span className="pref-label">Appearance</span>
            <div className="seg" role="group" aria-label="Appearance">
              {(['light', 'dark'] as const).map((t) => (
                <button key={t} type="button" aria-pressed={(profile.theme ?? document.documentElement.dataset.theme ?? 'light') === t} onClick={() => setTheme(t)}>{t === 'light' ? 'Light' : 'Dark'}</button>
              ))}
            </div>
          </div>
          {themeError && <p className="error" role="alert">{themeError}</p>}
          <label className="pref-row">
            <span className="pref-label">Time zone</span>
            <select value={profile.timezone} onChange={(e) => setZone(e.target.value)}>
              <optgroup label="Suggested">
                {[...new Set([profile.timezone, deviceZone])].map((z) => <option key={z} value={z}>{zoneLabel(z)}</option>)}
              </optgroup>
              <optgroup label="All time zones">
                {zones.map((z) => <option key={z}>{z}</option>)}
              </optgroup>
            </select>
          </label>
          {zoneError && <p className="error" role="alert">{zoneError}</p>}
          <NotificationSettings />
          <div className="pref-item">
            <div className="pref-row">
              <span className="pref-label">Saved colors</span>
            </div>
            {colors.length ? (
              <ul className="saved-colors">
                {colors.map((c) => (
                  <li key={c.id} className="saved-color">
                    <span className="color-dot" style={{ ['--c' as string]: c.hex }} />
                    <span>{c.name}</span>
                    <button type="button" className="saved-color-remove" aria-label={`Remove ${c.name}`} onClick={(e) => void removeColor(c.id, e.currentTarget.closest('li'))}><Icon name="close" size={14} /></button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="setting-text">Colors you save while choosing a class or event color show up here and in every color picker.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
