import { useState } from 'react';
import { CanvasSettings } from './canvas-settings';
import { NotificationSettings } from './notification-settings';
import { api } from '../../lib/api';
import { updateProfile, useProfile } from '../../lib/use-profile';
import { useSavedColors } from '../../lib/use-saved-colors';

const zones = Intl.supportedValuesOf('timeZone');

/** Reset a per-purpose token; the new value is shown once (only its hash is stored). */
function TokenReset({ purpose, label, help }: { purpose: 'quick_add' | 'ics'; label: string; help: string }) {
  const [issued, setIssued] = useState<{ token: string; url: string } | null>(null);
  const [error, setError] = useState('');
  async function reset() {
    if (!confirm(`Make a new ${label}? The old one stops working.`)) return;
    try {
      setIssued(await api('/api/tokens', { purpose }));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div>
      <p className="muted">{help}</p>
      <button type="button" onClick={reset}>New {label}</button>
      {error && <p className="error">{error}</p>}
      {issued && (
        <div className="card">
          <p>Copy it now; it won't be shown again.</p>
          {purpose === 'ics' ? (
            <>
              <p>Subscription link: <span className="secret">{issued.url}</span></p>
              <p><a href={issued.url.replace(/^https?:/, 'webcal:')}>Subscribe in Apple Calendar</a> · In Google Calendar: Other calendars → + → From URL, paste the link.</p>
            </>
          ) : (
            <>
              <p>Endpoint: <span className="secret">POST {issued.url}</span></p>
              <p>Token: <span className="secret">{issued.token}</span></p>
            </>
          )}
          <button type="button" onClick={() => navigator.clipboard.writeText(purpose === 'ics' ? issued.url : issued.token)}>Copy</button>
        </div>
      )}
    </div>
  );
}

export function SettingsPage() {
  const profile = useProfile();
  const { colors, remove } = useSavedColors();
  if (!profile) return null;
  return (
    <div className="form">
      <h2>Settings</h2>
      <NotificationSettings />
      <section className="card">
        <h3>Timezone</h3>
        <select value={profile.timezone} onChange={(e) => void updateProfile({ timezone: e.target.value })}>
          {zones.map((z) => <option key={z}>{z}</option>)}
        </select>
      </section>
      <CanvasSettings />
      <section className="card" id="ics">
        <h3>Calendar subscription link</h3>
        <TokenReset
          purpose="ics"
          label="subscription link"
          help="A private link Apple Calendar, Google Calendar and others can subscribe to. It has classes, coursework and events, and leaves out completed items. Make a new one if it leaks; the old link stops working."
        />
      </section>
      <section className="card" id="quick-add">
        <h3>Quick add from anywhere</h3>
        <TokenReset
          purpose="quick_add"
          label="quick-add token"
          help="Lets an iOS Shortcut (action button) or any script add items. Send JSON {&quot;text&quot;: &quot;…&quot;} with the header Authorization: Bearer <token>. Setup steps: docs/ios-shortcut.md."
        />
      </section>
      <section className="card">
        <h3>Saved colors</h3>
        <ul className="plain">
          {colors.map((c) => (
            <li key={c.id}>
              <span className="color-dot" style={{ background: c.hex }} />{c.name}{' '}
              <button type="button" className="link" onClick={() => remove(c.id)}>Remove</button>
            </li>
          ))}
          {!colors.length && <li className="muted">Save colors from any color picker.</li>}
        </ul>
      </section>
    </div>
  );
}
