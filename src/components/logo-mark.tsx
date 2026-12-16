// The pencil-"p" mark; same art as design/mark.svg (the source for the favicons and PWA icons).
const body = 'M19.5 45.6L24.2 23.6C25.9 15.8 30.4 8.6 38.4 8.6 45.5 8.6 52 13.5 52 20.4 52 27.5 46.5 31.6 39.5 32.4L22.5 35.4';
const cone = 'translate(19.5 45.6) rotate(12)';
// Charcoal in every theme: the outline is the logo's identity. On dark paper it melts away and the yellow p
// stands alone; a lighter line read as a gray halo.
const LINE = '#343434';
const line = { fill: LINE };

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="logo-mark">
      <g transform="translate(8.7 25.4) rotate(28)">
        <rect x="-1.75" y="-4.05" width="16" height="8.1" rx="2.6" style={line} />
        <rect y="-2.3" width="5.4" height="4.6" rx="1" fill="#F09A92" />
        <rect x="6.2" y="-2.3" width="8" height="4.6" fill="#919191" />
      </g>
      <path d="M-4.25 0H4.25L0 13Z" transform={cone} style={{ ...line, stroke: LINE }} strokeWidth="3.5" strokeLinejoin="round" />
      <path d={body} fill="none" style={{ stroke: LINE }} strokeWidth="12" strokeLinejoin="round" />
      <path d={body} fill="none" stroke="#FCD056" strokeWidth="8.5" strokeLinejoin="round" />
      <path d="M-4.25 0-2.1 6.5H2.1L4.25 0Q2.83-2.2 1.42 0 0-2.2-1.42 0-2.83-2.2-4.25 0Z" transform={cone} fill="#F6DBA4" />
    </svg>
  );
}
