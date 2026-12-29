import { useMemo, useState } from 'react';
import { todayIn } from '../../../shared/time';
import { deviceZone, sameClock, zoneName } from '../../lib/device-zone';
import { formatTime } from '../../lib/format';
import { isOnline, OFFLINE_EDIT } from '../../lib/online';
import { useNow } from '../../lib/use-now';
import { updateProfile, type Profile } from '../../lib/use-profile';
import { keepZone, keptZone } from '../../lib/kept-zone';

const SETTLING_MS = 60_000;

export function ZoneCheck({ profile }: { profile: Profile }) {
  const now = useNow();
  const here = deviceZone();
  const saved = profile.timezone;
  const day = todayIn(saved, now);
  const differs = useMemo(() => !!here && !sameClock(here, saved, new Date(`${day}T12:00:00Z`)), [here, saved, day]);
  const question = `${profile.user_id} ${saved} ${here}`;
  const [kept, setKept] = useState(keptZone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isBrandNew = now.getTime() - Date.parse(profile.created_at) < SETTLING_MS;
  if (!here || !differs || isBrandNew || kept === question) return null;

  const keep = () => {
    keepZone(question);
    setKept(question);
  };
  async function change() {
    setBusy(true);
    setError('');
    try {
      await updateProfile({ timezone: here! }, profile.user_id);
    } catch {
      setError(isOnline() ? 'Couldn’t change that. Try again.' : OFFLINE_EDIT);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="zone-check" aria-labelledby="zone-check-title">
      <h2 id="zone-check-title">Are you on {zoneName(here, now)} now?</h2>
      <dl className="zone-clocks">
        <div><dt>This device</dt><dd>{formatTime(now, here)}</dd></div>
        <div><dt>Your calendar</dt><dd>{formatTime(now, saved)}</dd></div>
      </dl>
      <p className="zone-note">Classes stay at the times you typed. Everything else moves to match.</p>
      <div className="zone-actions">
        <button type="button" className="btn primary small" disabled={busy} onClick={change}>Use {zoneName(here, now)}</button>
        <button type="button" className="btn small" onClick={keep}>Keep {zoneName(saved, now)}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
