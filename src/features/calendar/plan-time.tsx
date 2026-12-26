import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import type { Tables } from '../../../shared/database.types';
import { planSessions, type Block } from '../../../shared/study-plan';
import { todayIn, utcToZoned } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { Squiggle } from '../../components/squiggle';
import { Toast } from '../../components/toast';
import { notifyDataChanged } from '../../lib/data-events';
import { OFFLINE_EDIT, useOnline } from '../../lib/online';
import { onPlanTimeRequest } from '../../lib/plan-request';
import { usePath } from '../../lib/router';
import { useProfile } from '../../lib/use-profile';
import type { CalendarData } from './build-items';
import { planInputs, sessionLabel, sessionTitle, startingMinutes } from './plan-inputs';
import { eraseSessions, pencilInSessions } from './plan-time-data';
import { loadCalendar } from './use-calendar-data';

type Work = Tables<'coursework'>;
type Notice = { text: string; ids: string[] };

const STEP = 30;
const MOST = 20 * 60;

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const hours = (minutes: number) => count(minutes / 60, 'hour');

export function PlanTimeHost() {
  const tz = useProfile()?.timezone;
  const path = usePath();
  const [work, setWork] = useState<Work | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => onPlanTimeRequest(setWork), []);
  useEffect(() => setWork(null), [path]);
  const closeNotice = useCallback(() => setNotice(null), []);

  const penciled = (ids: string[]) => {
    setWork(null);
    setNotice({ text: `Penciled in ${count(ids.length, 'session')}`, ids });
    notifyDataChanged();
  };
  const undo = async (ids: string[]) => {
    setNotice(null);
    try {
      await eraseSessions(ids);
    } catch {
      setNotice({ text: 'Couldn’t undo. Check your connection and try again.', ids: [] });
    }
    notifyDataChanged();
  };

  return (
    <>
      {work && tz && <PlanSheet key={work.id} work={work} tz={tz} onClose={() => setWork(null)} onPenciled={penciled} />}
      {notice && (
        <Toast key={notice.ids.join()} onClose={closeNotice} undo={notice.ids.length ? () => void undo(notice.ids) : undefined}>
          <span>{notice.text}</span>
        </Toast>
      )}
    </>
  );
}

function PlanSheet({ work, tz, onClose, onPenciled }: { work: Work; tz: string; onClose: () => void; onPenciled: (ids: string[]) => void }) {
  const [now, setNow] = useState(() => new Date());
  const [data, setData] = useState<CalendarData | null>(null);
  const [minutes, setMinutes] = useState(() => startingMinutes(work.kind));
  const [removed, setRemoved] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const offline = !useOnline();
  const list = useRef<HTMLUListElement>(null);
  const more = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (offline) return;
    let live = true;
    loadCalendar(todayIn(tz, now), utcToZoned(new Date(work.due_at), tz).date, tz).then(
      (loaded) => {
        if (!live) return;
        setData(loaded);
        setLoadFailed(false);
      },
      () => live && setLoadFailed(true),
    );
    return () => void (live = false);
  }, [work.due_at, tz, now, offline]);

  const inputs = data && planInputs(data, work, now, tz);
  const plan = inputs && planSessions({ now, due: inputs.due, minutes, busy: inputs.busy, tz });
  const sessions = plan?.sessions.filter((s) => !removed.includes(s.startsAt.getTime())) ?? [];

  const change = (by: number) => {
    setMinutes(Math.min(MOST, Math.max(STEP, minutes + by)));
    setRemoved([]);
  };
  const remove = (session: Block, index: number) => {
    flushSync(() => setRemoved([...removed, session.startsAt.getTime()]));
    const left = list.current?.querySelectorAll('button');
    (left?.[index] ?? left?.[index - 1] ?? more.current)?.focus();
  };

  async function pencil() {
    if (sessions.some((s) => s.startsAt.getTime() < Date.now())) {
      setNow(new Date());
      setError('Some of those times have passed. Check the new ones.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      onPenciled(await pencilInSessions(sessions.map((s) => ({
        title: sessionTitle(work),
        starts_at: s.startsAt.toISOString(),
        duration_minutes: (s.endsAt.getTime() - s.startsAt.getTime()) / 60_000,
        color: inputs!.color,
        timezone: tz,
        source: 'manual',
      }))));
    } catch {
      setBusy(false);
      setError('Couldn’t save that. Check your connection and try again.');
    }
  }

  const head = (
    <div>
      <h2>Plan time</h2>
      <p className="plan-for">{work.title}</p>
    </div>
  );

  return (
    <Modal title="Plan time" head={head} onClose={onClose}>
      <div className="plan-hours" role="group" aria-label="Total time">
        <button type="button" className="btn" aria-label="Less time" aria-disabled={minutes <= STEP} onClick={() => change(-STEP)}><Icon name="minus" /></button>
        <output aria-live="polite">{hours(minutes)}</output>
        <button ref={more} type="button" className="btn" aria-label="More time" aria-disabled={minutes >= MOST} onClick={() => change(STEP)}><Icon name="plus" /></button>
      </div>
      {!data && !loadFailed && !offline && <Squiggle />}
      {inputs && inputs.planned > 0 && <p className="plan-note">You already have {hours(inputs.planned)} planned.</p>}
      {plan && plan.missing > 0 && (
        <p className="plan-note" role="status">
          {plan.missing < minutes ? `Only ${(minutes - plan.missing) / 60} of ${hours(minutes)} fit before it’s due.` : 'No time fits before it’s due.'}
        </p>
      )}
      <ul ref={list} className="plan-sessions" style={{ '--c': inputs?.color } as CSSProperties}>
        {sessions.map((s, i) => {
          const label = sessionLabel(s.startsAt, s.endsAt, tz);
          return (
            <li key={s.startsAt.getTime()}>
              <span>{label}</span>
              <button type="button" className="icon-button" aria-label={`Remove ${label}`} onClick={() => remove(s, i)}><Icon name="close" size={18} /></button>
            </li>
          );
        })}
      </ul>
      {!data && loadFailed && <p className="error" role="alert">Couldn’t load your calendar. Check your connection and try again.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {offline && <p className="offline-note" role="status">{OFFLINE_EDIT}</p>}
      <div className="sheet-actions">
        <button type="button" className="btn block primary done-btn" disabled={busy || offline || !sessions.length} onClick={pencil}>
          {sessions.length ? `Pencil in ${count(sessions.length, 'session')}` : 'Pencil in'}
        </button>
      </div>
    </Modal>
  );
}
