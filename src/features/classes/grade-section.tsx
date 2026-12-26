import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { COURSEWORK_KINDS, type CourseworkKind } from '../../../shared/coursework';
import { formatPercent, gradeSummary, needed, parseScore, SCORE_ERROR, weightsFrom, type Need, type Scored, type Weights } from '../../../shared/grades';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { OFFLINE_EDIT, useOnline } from '../../lib/online';
import { saveScore, saveWeights } from './grade-data';

const SAVE_FAILED = 'Couldn’t save that. Check your connection and try again.';
const START_GOAL = 90;
const PLURALS: Record<CourseworkKind, string> = { assignment: 'Assignments', quiz: 'Quizzes', exam: 'Exams', project: 'Projects' };

function answer(need: Exclude<Need, { kind: 'final' }>, goal: number): string {
  switch (need.kind) {
    case 'secured':
      return 'You have it even with zeros.';
    case 'needs':
      return `You need ${formatPercent(need.percent, 'up')} on what’s left.`;
    case 'beyond':
      return `You’d need ${formatPercent(need.percent, 'up')}, so ${goal} is out of reach without extra credit.`;
  }
}

export function GradeSection({ classId, weights, items }: { classId: string; weights: Weights | null; items: Scored[] }) {
  const [editing, setEditing] = useState(false);
  const sheet = editing && <WeightsSheet classId={classId} weights={weights} onClose={() => setEditing(false)} />;
  return (
    <>
      {weights ? (
        <Grade weights={weights} items={items} onEdit={() => setEditing(true)} />
      ) : (
        <button type="button" className="text-button grade-start" onClick={() => setEditing(true)}><Icon name="plus" size={18} />Track your grade</button>
      )}
      {sheet}
    </>
  );
}

function Grade({ weights, items, onEdit }: { weights: Weights; items: Scored[]; onEdit: () => void }) {
  const [goal, setGoal] = useState(START_GOAL);
  const need = needed(items, weights, goal);
  const { soFar } = gradeSummary(weights, items);
  return (
    <section className="grade" aria-labelledby="grade-title">
      <div className="grade-head">
        <h2 id="grade-title" className="grade-title">Grade</h2>
        <button type="button" className="icon-button" aria-label="Edit grade weights" onClick={onEdit}><Icon name="edit" size={18} /></button>
      </div>
      {need.kind === 'final' ? (
        <p className="grade-now">Final grade <strong>{formatPercent(need.grade)}</strong></p>
      ) : (
        <>
          <p className="grade-now">{soFar === null ? 'No scores yet.' : <><strong>{formatPercent(soFar)}</strong> so far</>}</p>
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

function WeightsSheet({ classId, weights, onClose }: { classId: string; weights: Weights | null; onClose: () => void }) {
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
      onClose();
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
  const [status, setStatus] = useState<{ error: string } | { saved: boolean }>({ saved: false });
  const sent = useRef(score);
  const queue = useRef(Promise.resolve());
  const commit = useRef(() => {});

  const save = () => {
    const read = parseScore(text);
    if (!read.ok) return setStatus({ error: SCORE_ERROR });
    const before = sent.current;
    if (disabled || read.score === before) return;
    sent.current = read.score;
    queue.current = queue.current.then(() => saveScore(id, read.score)).then(
      () => setStatus({ saved: true }),
      (err: unknown) => {
        console.error(err);
        sent.current = before;
        setStatus({ error: SAVE_FAILED });
      },
    );
  };
  useLayoutEffect(() => {
    commit.current = save;
  });

  useEffect(() => () => commit.current(), []);

  return (
    <form className="score-field" noValidate onSubmit={(e) => (e.preventDefault(), save())}>
      <label htmlFor="score">Score</label>
      <span className="percent-field">
        <input
          id="score" type="text" inputMode="decimal" autoComplete="off" disabled={disabled} value={text}
          onChange={(e) => (setText(e.target.value), setStatus({ saved: false }))}
          onBlur={save}
        />
        <span aria-hidden>%</span>
      </span>
      <button type="submit" className="btn" disabled={disabled}>Save</button>
      <p className={'error' in status ? 'error' : 'muted'} role="status">{'error' in status ? status.error : status.saved && 'Saved'}</p>
    </form>
  );
}
