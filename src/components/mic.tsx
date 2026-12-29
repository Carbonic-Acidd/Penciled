import { useEffect, useId, useRef, type RefObject } from 'react';
import { heardLevel } from '../lib/heard-level';
import { reducedMotion } from '../lib/use-media-query';

const IDLE = { capsule: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z', stand: 'M6 11a6 6 0 0 0 12 0M12 17v4' };
const LISTENING = {
  capsule: 'M12 .8C15.6 .6 17.7 3 17.6 6.2L17.7 10.6C17.6 14 15.4 16.2 12 16.1C8.5 16.2 6.3 13.9 6.4 10.6L6.3 6.2C6.4 3 8.6 .9 12.5 .9',
  stand: 'M3.3 11C3.5 16.2 7.3 19.6 12 19.5C16.9 19.6 20.6 16 20.7 10.8M12.1 19.8L11.9 23',
};
const CAPSULE_BOTTOM = 16.1;
const CAPSULE_HEIGHT = 14.6;
const QUIET = 0.24;
const LOUD = 0.95;
const STILL = 0.6;
const EASE_MS = 80;
const SOUND_ARCS = [{ radius: 11.8, from: 0.4 }, { radius: 14.6, from: 0.6 }];
const ARC_ANGLE = 0.5;

function penciledEdge(level: number, seconds: number) {
  const y = CAPSULE_BOTTOM - level * CAPSULE_HEIGHT;
  return Array.from({ length: 8 }, (_, i) => {
    const x = 5 + i * 2;
    const tooth = i % 2 ? -0.7 : 0.7;
    return `${i ? 'L' : 'M'}${x} ${(y + tooth + level * Math.sin(x * 0.6 + seconds * 7)).toFixed(2)}`;
  }).join('');
}

function soundArcs(level: number) {
  return SOUND_ARCS.flatMap(({ radius, from }) => {
    const angle = ARC_ANGLE * Math.min(1, (level - from) / 0.25);
    if (angle <= 0) return [];
    const dx = radius * Math.cos(angle);
    const dy = radius * Math.sin(angle);
    return [1, -1].map((side) => `M${(12 + side * dx).toFixed(2)} ${(9 - dy).toFixed(2)}A${radius} ${radius} 0 0 ${side > 0 ? 1 : 0} ${(12 + side * dx).toFixed(2)} ${(9 + dy).toFixed(2)}`);
  }).join('');
}

export function Mic({ listening, heardAt }: { listening: boolean; heardAt: RefObject<number> }) {
  const clip = useId();
  const fill = useRef<SVGPathElement>(null);
  const edge = useRef<SVGPathElement>(null);
  const arcs = useRef<SVGPathElement>(null);

  useEffect(() => {
    if (!listening) return;
    const show = (level: number, seconds: number) => {
      const top = penciledEdge(level, seconds);
      edge.current?.setAttribute('d', top);
      fill.current?.setAttribute('d', `${top}V30H5Z`);
      arcs.current?.setAttribute('d', soundArcs(level));
    };
    if (reducedMotion()) return show(STILL, 0);
    let level = 0;
    let last = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const target = QUIET + (LOUD - QUIET) * heardLevel(heardAt, now);
      level += (target - level) * (1 - Math.exp(-Math.max(0, now - last) / EASE_MS));
      last = now;
      show(level, now / 1000);
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [listening, heardAt]);

  const { capsule, stand } = listening ? LISTENING : IDLE;
  return (
    <svg className={`icon mic${listening ? ' hearing' : ''}`} width="20" height="20" viewBox="0 0 24 24" aria-hidden>
      {listening && (
        <>
          <clipPath id={clip}><path d={capsule} /></clipPath>
          <g clipPath={`url(#${clip})`}>
            <path ref={fill} className="mic-fill" />
            <path className="mic-hatch" d="M4 9L11 2M5 14L18 2M9 17L19 8M14 18L19 13" />
            <path ref={edge} className="mic-edge" />
          </g>
          <path ref={arcs} className="mic-arcs" />
        </>
      )}
      <path d={capsule} />
      <path d={stand} />
    </svg>
  );
}
