import { useEffect, useRef, type RefObject } from 'react';
import { heardLevel } from '../../lib/heard-level';
import { reducedMotion } from '../../lib/use-media-query';

/**
 * The sentence's underline, alive while listening: the line itself ripples, tapered to flat at both ends, swelling
 * each time words arrive (heardAt) and settling back in the pauses. An accent echo runs behind it.
 */
export function VoiceLine({ heardAt }: { heardAt: RefObject<number> }) {
  const svg = useRef<SVGSVGElement>(null);
  const line = useRef<SVGPathElement>(null);
  const echo = useRef<SVGPathElement>(null);

  useEffect(() => {
    const still = reducedMotion();
    const born = performance.now();
    let amp = 0;
    let frame = 0;
    const wave = (w: number, t: number, a: number, k: number, phase: number) => {
      let d = '';
      for (let x = 0; x <= w; x += 3) {
        const taper = Math.sin((Math.PI * x) / w) ** 2;
        const y = 12 + a * taper * (0.65 * Math.sin(x * k + t * 8 + phase) + 0.35 * Math.sin(x * k * 2.4 - t * 5.5 + phase));
        d += `${x ? 'L' : 'M'}${x} ${y.toFixed(2)}`;
      }
      return d;
    };
    const draw = (now: number) => {
      const w = svg.current?.clientWidth ?? 0;
      const t = (now - born) / 1000;
      // A small idle ripple says "listening"; words push it up, then it decays over about half a second.
      const speaking = heardLevel(heardAt, now);
      const target = still ? 0.35 : 0.18 + 0.82 * speaking * (0.75 + 0.25 * Math.sin(t * 11));
      amp += (target - amp) * 0.15;
      if (w) {
        line.current?.setAttribute('d', wave(w, t, amp * 9, 0.05, 0));
        echo.current?.setAttribute('d', wave(w, t * 0.8, amp * 6, 0.034, 2.1));
      }
      if (!still || amp < target - 0.01) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [heardAt]);

  return (
    <svg ref={svg} className="voice-line" aria-hidden>
      <path ref={echo} className="echo" />
      <path ref={line} />
    </svg>
  );
}
