import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../components/icon';
import { useCached } from '../../lib/cache';
import { cachedCanvas, fetchCanvas } from '../../lib/canvas';
import { openAdd } from '../../lib/open-add';
import { navigate } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { firstSteps } from './first-steps';

async function countStarted() {
  const count = async (table: 'semesters' | 'events' | 'coursework') => {
    const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true });
    if (error) throw error;
    return count ?? 0;
  };
  const [semesters, events, coursework] = await Promise.all([count('semesters'), count('events'), count('coursework')]);
  return { semesters, added: events + coursework };
}

const isConnected = (canvas: ReturnType<typeof cachedCanvas>) => !!canvas?.status && (canvas.status.connected || canvas.status.usingFixtures);

export function FirstStepsCard() {
  const { data: counts } = useCached('first-steps', countStarted, { keep: 1 });
  const [canvas, setCanvas] = useState(() => isConnected(cachedCanvas()));
  const check = useCallback(() => void fetchCanvas().then((c) => setCanvas(isConnected(c)), () => {}), []);
  useEffect(check, [check]);
  if (!counts) return null;
  return (
    <section className="card cal-start" aria-labelledby="cal-start-title">
      <h2 id="cal-start-title">Let’s fill this in</h2>
      <ul className="first-steps">
        {firstSteps({ ...counts, canvas }).map(({ id, title, hint, isDone, to }) => (
          <li key={id} className={`first-step${isDone ? ' is-done' : ''}`}>
            <button type="button" onClick={() => (to ? navigate(to) : openAdd())}>
              <span className="first-step-mark" aria-hidden>{isDone && <Icon name="check" size={16} />}</span>
              <span className="first-step-text">
                <span className="first-step-title">{isDone && <span className="sr-only">Done: </span>}{title}</span>
                {!isDone && <span className="first-step-hint">{hint}</span>}
              </span>
              {!isDone && <Icon name="right" size={18} />}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
