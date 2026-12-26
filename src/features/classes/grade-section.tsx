import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { COURSEWORK_KINDS, type CourseworkKind } from '../../../shared/coursework';
import { formatPercent, gradeSummary, needed, parseScore, SCORE_ERROR, weightsFrom, type Need, type Scored, type Weights } from '../../../shared/grades';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { queueSave } from '../../components/progress-control';
import { Toast } from '../../components/toast';
import { OFFLINE_EDIT, useOnline } from '../../lib/online';
import { saveScore, saveWeights, setLostScore, useLostScore } from './grade-data';

const SAVE_FAILED = 'Couldn’t save that. Check your connection and try again.';
const START_GOAL = 90;
const PLURALS: Record<CourseworkKind, string> = { assignment: 'Assignments', quiz: 'Quizzes', exam: 'Exams', project: 'Projects' };

function answer(need: Exclude<Need, { kind: 'final' | 'complete' }>, goal: number): string {
  switch (need.kind) {
    case 'secured':
      return 'You have it even with zeros.';
    case 'needs':
      return `You need ${formatPercent(need.percent, 'up')} on what’s left.`;
    case 'beyond':
      return `You’d need ${formatPercent(need.percent, 'up')}, so ${goal} is out of reach without extra credit.`;
  }
}

type GradeProps = { weights: Weights; items: Scored[]; ended: boolean };

export function GradeSection({ classId, weights, items, ended, reload }: Omit<GradeProps, 'weights'> & { classId: string; weights: Weights | null; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const home = useRef<HTMLElement | null>(null);
  const setHome = (el: HTMLElement | null) => void (home.current = el);
  const openedFrom = useRef<HTMLElement | null>(null);
  const saved = useRef(false);
  useEffect(() => {
    if (editing || !saved.current) return;
    saved.current = false;
    if (home.current !== openedFrom.current) home.current?.focus({ preventScroll: true });
  }, [editing]);
  const open = () => {
    openedFrom.current = home.current;
    setEditing(true);
  };
  const afterSave = async () => {
    await reload();
    saved.current = true;
    setEditing(false);
  };
  return (
    <>
      {weights ? (
        <Grade weights={weights} items={items} ended={ended} cardRef={setHome} onEdit={open} />
      ) : (
        <button ref={setHome} type="button" className="text-button grade-start" onClick={open}><Icon name="plus" size={18} />Track your grade</button>
      )}
      {editing && <WeightsSheet classId={classId} weights={weights} onSaved={afterSave} onClose={() => setEditing(false)} />}
    </>
  );
}

function Grade({ weights, items, ended, cardRef, onEdit }: GradeProps & { cardRef: (el: HTMLElement | null) => void; onEdit: () => void }) {
  const [goal, setGoal] = useState(START_GOAL);
  const need = needed(items, weights, goal, ended);
  const { soFar } = gradeSummary(weights, items);
  return (
    <section ref={cardRef} tabIndex={-1} className="grade" aria-labelledby="grade-title">
      <div className="grade-head">
        <h2 id="grade-title" className="grade-title">Grade</h2>
        <button type="button" className="icon-button" aria-label="Edit grade weights" onClick={onEdit}><Icon name="edit" size={18} /></button>
      </div>
      {need.kind === 'final' ? (
        <p className="grade-now">Final grade <strong>{formatPercent(need.grade)}</strong></p>
      ) : (
        <p className="grade-now">{soFar === null ? 'No scores yet.' : <><strong>{formatPercent(soFar)}</strong> so far</>}</p>
      )}
      {need.kind !== 'final' && need.kind !== 'complete' && (
        <>
          <div className="grade-goal" role="group" aria-label="Goal grade">
            <span>Finish with</span>
            <span className="grade-stepper">
              <button type="button" aria-label="Lower goal" disabled={goal <= 0} onClick={() => setGoal(goal - 1)}>−</button>
              <output aria-live="polite">{goal}</output>
              <button type="button" aria-label="Raise goal" disabled={goal >= 100} onClick={() => setGoal(goal + 1)}>+</button>
            </span>
          </div>
          <p className="grade-need" aria-live="polite">{answer(need, goal)}</p>
        </>
      )}
    </section>
  );
}

function WeightsSheet({ classId, weights, onSaved, onClose }: { classId: string; weights: Weights | null; onSaved: () => Promise<void>; onClose: () => void }) {
  const offline = !useOnline();
  const [fields, setFields] = useState(() => {
    const shown = (kind: CourseworkKind) => (weights?.[kind] ? String(weights[kind]) : '');
    return { assignment: shown('assignment'), quiz: shown('quiz'), exam: shown('exam'), project: shown('project') };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const read = weightsFrom(fields);
    if (!read.ok) return setError(read.error);
    setBusy(true);
    setError('');
    try {
      await saveWeights(classId, read.weights);
      await onSaved();
    } catch (err) {
      console.error(err);
      setError(SAVE_FAILED);
      setBusy(false);
    }
  }

  return (
    <Modal title="Grade weights" onClose={onClose}>
      <form className="form grade-weights" onSubmit={submit} noValidate>
        <div className="two">
          {COURSEWORK_KINDS.map((kind) => (
            <label key={kind}>
              {PLURALS[kind]}
              <span className="percent-field">
                <input type="text" inputMode="decimal" autoComplete="off" disabled={offline} value={fields[kind]} onChange={(e) => setFields({ ...fields, [kind]: e.target.value })} />
                <span aria-hidden>%</span>
              </span>
            </label>
          ))}
        </div>
        {weights && <p className="muted grade-hint">Clear them all to stop tracking.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {offline && <p className="offline-note" role="status">{OFFLINE_EDIT}</p>}
        <button type="submit" className="btn primary block" disabled={busy || offline}>Save</button>
      </form>
    </Modal>
  );
}

export function ScoreField({ id, score, disabled }: { id: string; score: number | null; disabled: boolean }) {
  const [text, setText] = useState(score === null ? '' : String(score));
  const [status, setStatus] = useState<{ error: string } | { saved: number | null } | null>(null);
  const confirmed = useRef(score);
  const sent = useRef(score);
  const writes = useRef(0);
  const mounted = useRef(true);
  const commit = useRef(() => {});
  const read = parseScore(text);

  const fail = (here: string, why: string) => {
    if (mounted.current) setStatus({ error: here });
    else setLostScore(`Couldn’t save the score. ${why}`);
  };
  const save = () => {
    if (!read.ok) return fail(SCORE_ERROR, SCORE_ERROR);
    const to = read.score;
    if (to === sent.current) return;
    if (disabled) return fail(OFFLINE_EDIT, 'You’re offline.');
    sent.current = to;
    const write = ++writes.current;
    setStatus(null);
    queueSave(() => saveScore(id, to)).then(
      () => {
        confirmed.current = to;
        if (write === writes.current) setStatus({ saved: to });
      },
      (err: unknown) => {
        console.error(err);
        if (write !== writes.current) return;
        sent.current = confirmed.current;
        fail(SAVE_FAILED, 'Check your connection.');
      },
    );
  };
  useLayoutEffect(() => {
    commit.current = save;
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      commit.current();
    };
  }, []);

  const error = status && 'error' in status ? status.error : '';
  const saved = status && 'saved' in status && read.ok && read.score === status.saved;

  return (
    <form className="score-field" noValidate onSubmit={(e) => (e.preventDefault(), save())}>
      <label htmlFor="score">Score</label>
      <span className="percent-field">
        <input
          id="score" type="text" inputMode="decimal" autoComplete="off" disabled={disabled} value={text}
          onChange={(e) => (setText(e.target.value), setStatus(null))}
          onBlur={save}
        />
        <span aria-hidden>%</span>
      </span>
      <button type="submit" className="btn" disabled={disabled}>Save</button>
      <p className={error ? 'error' : 'muted'} role="status">{error || (saved && 'Saved')}</p>
    </form>
  );
}

export function LostScoreNotice() {
  const message = useLostScore();
  return message ? <Toast onClose={() => setLostScore('')}>{message}</Toast> : null;
}
