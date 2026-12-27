import { Link, navigate } from '../../lib/router';
import { useEffect, useState } from 'react';
import { CanvasSettings } from './canvas-settings';
import { CopyBlock } from './copy-block';
import { NotificationSettings } from './notification-settings';
import { ColorWheel, useColorWheel } from '../../components/color-picker';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { api } from '../../lib/api';
import { erase } from '../../lib/erase';
import { isOnline } from '../../lib/online';
import { signOut } from '../../lib/sign-out';
import { supabase } from '../../lib/supabase';
import { themeChoice, type ThemeChoice } from '../../lib/theme';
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

const THEMES: { value: ThemeChoice; label: string; name?: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Auto', name: 'Auto, match this device' },
];

/** The calendar subscription: a Create button; the new link is shown once below (only its token's hash is stored). */
function IcsReset() {
  const label = 'subscription link';
  const [issued, setIssued] = useState<{ token: string; url: string } | null>(null);
  const [error, setError] = useState('');
  async function reset() {
    if (!confirm(`Create a new ${label}? Any ${label} you made before stops working.`)) return;
    try {
      setIssued(await api('/api/tokens', { purpose: 'ics' }));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="pref-item" id="ics">
      <div className="pref-row">
        <span className="pref-label">
          <h3 className="pref-title">Calendar subscription</h3>
          <span className="pref-sub">See your classes, coursework and events in Apple or Google Calendar. Finished items are left out.</span>
        </span>
        {!issued && <button type="button" className="btn small" onClick={reset}>Create {label}</button>}
      </div>
      {issued && (
        <div className="token-issued" data-unsaved>
          <p className="setting-text"><strong>Copy it now.</strong> It won’t be shown again. If it ever leaks, come back and create a new one.</p>
          <CopyBlock value={issued.url} />
          <p className="setting-text">
            <a href={issued.url.replace(/^https?:/, 'webcal:')}>Subscribe in Apple Calendar</a>. In Google Calendar, choose Other calendars, then + and From URL, and paste the link.
          </p>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Quick add from the iPhone: the way into its setup page (which makes the key). */
function QuickAddRow() {
  return (
    <div className="pref-item" id="quick-add">
      <div className="pref-row">
        <span className="pref-label">
          <h3 className="pref-title">Quick add from your iPhone</h3>
          <span className="pref-sub">Hold the Action button and say a sentence: it’s on your calendar without opening the app.</span>
        </span>
        <Link to="/settings/shortcut" className="btn small">Manage</Link>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const profile = useProfile();
  const { colors, save, remove } = useSavedColors();
  const { open: addingColor, setOpen: setAddingColor, toggle: addColor, panel: wheelPanel, close: closeWheel } = useColorWheel();
  const [email, setEmail] = useState('');
  const [themeError, setThemeError] = useState('');
  const [zoneError, setZoneError] = useState('');
  const failed = (e: Error) => (isOnline() ? 'Couldn’t save this. Check your connection and try again.' : e.message);
  function setTheme(theme: ThemeChoice) {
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
      </div>
      <div className="settings-grid">
        <div className="settings-col">
          <section className="card setting-card" id="canvas"><CanvasSettings /></section>
          <section className="card setting-card">
            <div className="card-head"><h2 className="card-title">Other apps</h2></div>
            <IcsReset />
            <QuickAddRow />
          </section>
        </div>
        <div className="settings-col">
          <section className="card setting-card">
            <div className="card-head"><h2 className="card-title">Preferences</h2></div>
            <div className="pref-row">
              <span className="pref-label">
                Appearance
                {profile.theme === 'auto' && <span className="pref-sub">Follows device</span>}
              </span>
              <div className="seg" role="group" aria-label="Appearance">
                {THEMES.map(({ value, label, name }) => (
                  <button key={value} type="button" aria-label={name} aria-pressed={themeChoice(profile.theme ?? document.documentElement.dataset.theme) === value} onClick={() => setTheme(value)}>{label}</button>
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
                <button ref={addColor} type="button" className="btn small" aria-expanded={addingColor} onClick={() => setAddingColor(!addingColor)}>Add a color</button>
              </div>
              {addingColor && <ColorWheel panel={wheelPanel} onCancel={closeWheel} onSave={(name, hex) => save(name, hex).then(closeWheel)} />}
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
                <p className="setting-text">Colors you save show up here and whenever you pick a color for a class or event.</p>
              )}
            </div>
          </section>
          <section className="card setting-card">
            <div className="card-head"><h2 className="card-title">Account</h2></div>
            <div className="pref-row">
              <span className="pref-label">
                {email && <>
                  <span className="pref-sub">Signed in as</span>
                  <span className="signed-in" translate="no"><EmailText email={email} /></span>
                </>}
              </span>
              <button type="button" className="btn small" onClick={() => void signOut().then((out) => out && navigate('/', true))}>Sign out</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/** The email with a line-break chance before "@", so a long address wraps between the name and the domain. */
function EmailText({ email }: { email: string }) {
  const at = email.lastIndexOf('@');
  return at > 0 ? <>{email.slice(0, at)}<wbr />{email.slice(at)}</> : <>{email}</>;
}
