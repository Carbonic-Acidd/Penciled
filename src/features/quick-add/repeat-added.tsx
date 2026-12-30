import type { CSSProperties } from 'react';
import type { QuickAddItem, Repeats } from '../../../shared/quick-add';
import { everyDays, splitSummary } from './repeat-words';

const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const CIRCLES = [
  'M19.5 3.4C11.5 1.6 4 6.4 3.4 13.6 2.8 20.4 8.6 25.4 15.4 24.8 22 24.2 26.4 18.6 25 12.2 23.6 6.4 16.4 3 8.8 6.6',
  'M8.6 5.4C3.6 8.6 2 15.6 5.6 20.6 9.4 25.8 17.6 26 22.4 21.8 26.6 18 26.6 10.8 22 6.8 17.6 3 11.4 2.8 5.4 8.4',
  'M22.4 6.6C16.6 1.4 7.4 2.8 4.2 9.6 1.4 16 5 23.4 12 25.2 19 26.8 25.6 21.6 25.6 14.4 25.4 7.8 18.6 2.6 10.8 4.8',
];

export function RepeatAdded({ item, repeat }: { item: QuickAddItem; repeat: Repeats }) {
  const { what, when } = splitSummary(item, repeat);
  return (
    <>
      <span className="repeat-what">Added {what}</span>
      <span className="sr-only"> {everyDays(repeat.weekdays)}, </span>
      <span className="week-strip" aria-hidden>
        {LETTERS.map((letter, day) => {
          const order = repeat.weekdays.indexOf(day);
          const isOn = order >= 0;
          return (
            <span key={day} className={isOn ? 'on' : undefined} style={{ '--order': order } as CSSProperties}>
              {isOn && <svg viewBox="0 0 28 28"><path pathLength={1} d={CIRCLES[day % CIRCLES.length]} /></svg>}
              {letter}
            </span>
          );
        })}
      </span>
      <span className="repeat-when">{when}</span>
    </>
  );
}
