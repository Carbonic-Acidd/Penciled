import { useMemo, useState } from 'react';
import { formatInstant, todayIn } from '../../../shared/time';
import { deviceZone, sameClock, zoneName } from '../../lib/device-zone';
import { formatTime } from '../../lib/format';
import { isOnline, OFFLINE_EDIT } from '../../lib/online';
import { useNow } from '../../lib/use-now';
import { updateProfile, type Profile } from '../../lib/use-profile';
import { keepZone, keptZone } from '../../lib/kept-zone';

const SETTLING_MS = 60_000;
const backToPage = () => document.getElementById('main')?.focus({ preventScroll: true });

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
    setError('');
    backToPage();
  };
  const dayDiffers = todayIn(here, now) !== todayIn(saved, now);
  const clock = (zone: string) => `${dayDiffers ? `${formatInstant(now, { timeZone: zone, weekday: 'short' })} ` : ''}${formatTime(now, zone)}`;
  const sameNow = clock(saved) === clock(here);
  const written = sameNow ? zoneName(saved, now) : clock(saved);
  const corrected = sameNow ? zoneName(here, now) : clock(here);

  async function change() {
    setBusy(true);
    setError('');
    try {
      await updateProfile({ timezone: here! }, profile.user_id);
      backToPage();
    } catch {
      setError(isOnline() ? 'Couldn’t change that. Try again.' : OFFLINE_EDIT);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="zone-check" aria-labelledby="zone-check-title">
      <h2 id="zone-check-title">Are you on {zoneName(here, now)} now?</h2>
      <p className="zone-fix">
        {sameNow ? 'Your calendar is on' : 'It’s'}{' '}
        <span className="sr-only">not </span>
        <s>
          {written}
          <svg viewBox="0 0 40 12" preserveAspectRatio="none" aria-hidden><path pathLength="100" d="M1.5 9C9 7.8 16 7.4 23 5.8s11-1.6 15.5-3" /></svg>
        </s>{' '}
        <span className="sr-only">but </span>
        <mark>{corrected}</mark>
        {!sameNow && ' here'}
      </p>
      <p className="zone-note">Classes keep their times. Everything else shifts.</p>
      <div className="zone-actions">
        <button type="button" className="btn primary" disabled={busy} onClick={change}>Use {zoneName(here, now)}</button>
        <button type="button" className="btn" onClick={keep}>Keep {zoneName(saved, now)}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
