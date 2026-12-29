import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../components/icon';
import { useCached } from '../../lib/cache';
import { cachedCanvas, fetchCanvas } from '../../lib/canvas';
import { openAdd } from '../../lib/open-add';
import { navigate } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { firstSteps, type Step } from './first-steps';

const NOTHING_YET = { semesters: 0, added: 0 };

async function countStarted() {
  const [semesters, added] = await Promise.all([
    supabase.from('semesters').select('id', { count: 'exact', head: true }),
    supabase.from('events').select('id', { count: 'exact', head: true }).eq('source', 'quick_add'),
  ]);
  if (semesters.error ?? added.error) throw semesters.error ?? added.error;
  return { semesters: semesters.count ?? 0, added: added.count ?? 0 };
}

function canvasState(canvas: ReturnType<typeof cachedCanvas>) {
  return canvas?.status ? canvas.status.connected || canvas.status.usingFixtures : null;
}

const seenOpen = new Set<Step['id']>();
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') seenOpen.clear();
});

function StepRow({ step, isNext, isKnown }: { step: Step; isNext: boolean; isKnown: boolean }) {
  const { id, title, hint, isDone, to } = step;
  const isFresh = isDone && seenOpen.has(id);
  useEffect(() => {
    if (isKnown && !isDone) seenOpen.add(id);
  }, [id, isDone, isKnown]);
  return (
    <li className={`first-step${isDone ? ' is-done' : ''}${isNext ? ' is-next' : ''}${isFresh ? ' is-fresh' : ''}`}>
      <button type="button" onClick={() => (to ? navigate(to) : openAdd())}>
        <span className="first-step-mark" aria-hidden>
          <svg viewBox="0 0 28 28">
            <path className="first-step-box" d="M4.5 6.4C10 5.3 16 6 22.6 5.2C21.8 10.8 22.7 17 22 23C16.4 22.4 10.6 23.5 5.2 22.8C5.8 17.4 4.6 11.4 5.3 5" />
            {isDone && <path className="first-step-tick" d="M8.5 13.6C10.6 15 12 17 13 19C16.2 12.4 20.6 6.6 26.4 2.4" />}
          </svg>
        </span>
        <span className="first-step-text">
          <span className="first-step-title">
            {isDone && <span className="sr-only">Done: </span>}
            <span className="first-step-words">{title}</span>
            {isDone && (
              <svg className="first-step-strike" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden onAnimationEnd={() => seenOpen.delete(id)}>
                <path d="M1 6.5C18 4.6 34 6.4 52 5.2S82 3.6 99 4.6" />
              </svg>
            )}
          </span>
          {isNext && <span className="first-step-hint">{hint}</span>}
        </span>
        {!isDone && <Icon name="right" size={18} />}
      </button>
    </li>
  );
}

export function FirstStepsCard() {
  const { data, error } = useCached('first-steps', countStarted, { keep: 1 });
  const [canvas, setCanvas] = useState(() => canvasState(cachedCanvas()));
  const check = useCallback(() => void fetchCanvas().then((c) => setCanvas((was) => canvasState(c) ?? was), () => {}), []);
  useEffect(check, [check]);
  if (!data && error === null) return null;
  const counts = data ?? NOTHING_YET;
  const steps = firstSteps({ ...counts, canvas: canvas === true });
  const next = steps.find((step) => !step.isDone);
  return (
    <section className="cal-start" aria-labelledby="cal-start-title">
      <svg className="cal-start-tear" viewBox="0 0 360 12" preserveAspectRatio="none" aria-hidden>
        <path d="M.5 12V7L11 4.5 17 8 29 5 36 6.5 47 2.5 55 7 68 5.5 74 8.5 86 3.5 97 6 104 4 118 7.5 126 5 139 6.5 147 2 156 6 170 4.5 178 8 189 5.5 201 7 209 3 222 6.5 231 5 244 8.5 252 4 263 6 276 3.5 284 7.5 297 5.5 305 6.5 317 2.5 326 7 339 5 347 8 359.5 5V12" />
      </svg>
      <div className="cal-start-page">
        <h2 id="cal-start-title">Let’s fill this in</h2>
        <ul className="first-steps">
          {steps.map((step) => (
            <StepRow key={step.id} step={step} isNext={step === next} isKnown={step.id !== 'canvas' || canvas !== null} />
          ))}
        </ul>
      </div>
    </section>
  );
}
