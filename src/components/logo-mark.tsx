// The pencil-"p" mark; same art as design/mark.svg (the source for the favicons and PWA icons).
// The outline is --outline, like the yellow + button: charcoal on light paper, near-black on dark paper.
const loop = 'M675 891C707 700 835 312 1032 312 1150 312 1253 382 1253 470 1253 600 1100 688 956 688 880 688 820 680 770 670';
const stem = 'M675 891C707 700 835 312 1032 312';
const cone = 'translate(675 891) rotate(8.8)';
const line = { fill: 'var(--outline)' };
const lineStroke = { stroke: 'var(--outline)' };

// squiggle: the graphite line the pencil just drew, as in the logo (sticks out past the box; class logo-squiggle).
export function LogoMark({ size = 28, squiggle = false }: { size?: number; squiggle?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="384 202 980 980" aria-hidden className="logo-mark" overflow="visible">
      <g transform="translate(431.2 526.4) rotate(21)">
        <rect x="-27" y="-91.5" width="330" height="183" rx="36" style={line} />
        <rect x="14" y="-62" width="68" height="124" rx="9" fill="#F09A92" />
        <rect x="103" y="-62" width="38" height="124" rx="6" fill="#C4C4C0" />
        <rect x="163" y="-62" width="63" height="124" rx="6" fill="#FCD056" />
      </g>
      <path d="M-66 0H66L18 245Z" transform={cone} style={{ ...line, ...lineStroke }} strokeWidth="68" strokeLinejoin="round" />
      <path d={loop} fill="none" style={lineStroke} strokeWidth="200" />
      <path d={loop} fill="none" stroke="#FCD056" strokeWidth="132" />
      {/* The stem again, so the loop's end tucks under it; the yellow runs on past the outline's end to hide the seam. */}
      <path d={stem} fill="none" style={lineStroke} strokeWidth="200" />
      <path d={`${stem} 1150 312 1253 382 1253 470`} fill="none" stroke="#FCD056" strokeWidth="132" />
      <path d="M-66 6Q-44-10-22 10 0-10 22 10 44-10 66 6L42.5 120Q9 100-24.9 120Z" transform={cone} fill="#F6DBA4" />
      {squiggle && (
        <path className="logo-squiggle" d="M670 1172C820 1125 1000 1075 1140 1056 1185 1050 1180 1080 1140 1110L1060 1172C1180 1150 1300 1135 1430 1128" pathLength={100} />
      )}
    </svg>
  );
}
