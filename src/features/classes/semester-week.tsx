import { Fragment, type CSSProperties } from 'react';

const MOST_MARKS = 60;
const wobble = (seed: number, most: number) => Math.sin(seed * 12.9898) * most;

function stroke(week: number, place: number): string {
  if (place === 4) return `M1.5 ${19 + wobble(week, 1)}Q18 ${14 + wobble(week, 1.5)} 38 ${6 + wobble(week + 2, 1)}`;
  const x = 7 + place * 8;
  return `M${x + wobble(week, 1.2)} ${3 + wobble(week + 3, 1)}Q${x - 1 + wobble(week + 1, 1.6)} 13 ${x - 0.5 + wobble(week + 7, 1.4)} ${23 + wobble(week + 5, 1)}`;
}

export function SemesterWeek({ week, weeks }: { week: number; weeks: number }) {
  const fives = weeks > MOST_MARKS ? [] : Array.from({ length: Math.ceil(weeks / 5) }, (_, five) => {
    const marks = Array.from({ length: Math.min(5, weeks - five * 5) }, (_, place) => ({ place, n: five * 5 + place + 1 }));
    return marks.sort((a, b) => Number(a.n <= week) - Number(b.n <= week));
  });
  return (
    <div className="semester-tally">
      {fives.length > 0 && <span className="tally-fives" aria-hidden>
        {fives.map((marks, five) => (
          <svg key={five} viewBox={`0 0 ${marks.length < 5 ? marks.length * 8 + 4 : 40} 26`}>
            {marks.map(({ place, n }) => (
              <Fragment key={n}>
                {n === week && <path pathLength={1} d={stroke(n, place)} className="edge" style={{ '--when': n / weeks } as CSSProperties} />}
                <path pathLength={1} d={stroke(n, place)} className={n === week ? 'made now' : n < week ? 'made' : undefined} style={{ '--when': n / weeks } as CSSProperties} />
              </Fragment>
            ))}
          </svg>
        ))}
      </span>}
      <span className="tally-week">Week {week} of {weeks}</span>
    </div>
  );
}
