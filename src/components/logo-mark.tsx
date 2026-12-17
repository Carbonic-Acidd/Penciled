// The pencil-p with its squiggle, cut from design/Polished Penciled Logo on Cream.png by `npm run icons`.
// Both are rendered and the theme's CSS shows one: on dark paper the outline is near-black so it still frames the pencil.
import light from './logo.png';
import dark from './logo-dark.png';

const LOGO_RATIO = 1.0598; // width / height, printed by `npm run icons`
// The cut-out's box in the original logo's pixels (its bounds plus 8px padding), so shapes below use the logo's coordinates.
const BOX = { x: 384, y: 205, w: 1063, h: 1003 };
// The squiggle's area (right of and under the pencil tip) and its centerline, traced from the logo.
const SQUIGGLE_AREA = '775,1015 1470,1015 1470,1215 640,1215 640,1195 690,1160 730,1090';
const SQUIGGLE_LINE = 'M670 1172C820 1115 990 1060 1140 1050 1185 1047 1180 1080 1140 1110L1045 1176C1180 1150 1300 1135 1430 1128';

// drawSquiggle: the squiggle draws itself in, as if the pencil just wrote it (class logo-draw animates the reveal).
// One per page: the mask id is fixed (the login screen).
export function LogoMark({ size = 28, drawSquiggle = false }: { size?: number; drawSquiggle?: boolean }) {
  const width = Math.round(size * LOGO_RATIO);
  if (!drawSquiggle)
    return (
      <span className="logo-mark" aria-hidden>
        <img className="logo-light" src={light} width={width} height={size} alt="" />
        <img className="logo-dark" src={dark} width={width} height={size} alt="" />
      </span>
    );
  const image = { x: BOX.x, y: BOX.y, width: BOX.w, height: BOX.h, mask: 'url(#logo-squiggle-mask)' };
  return (
    <svg className="logo-mark" width={width} height={size} viewBox={`${BOX.x} ${BOX.y} ${BOX.w} ${BOX.h}`} aria-hidden>
      <mask id="logo-squiggle-mask" maskUnits="userSpaceOnUse" x={BOX.x} y={BOX.y} width={BOX.w} height={BOX.h}>
        <rect x={BOX.x} y={BOX.y} width={BOX.w} height={BOX.h} fill="#fff" />
        <polygon points={SQUIGGLE_AREA} fill="#000" />
        <path className="logo-draw" d={SQUIGGLE_LINE} pathLength={100} fill="none" stroke="#fff" strokeWidth="84" strokeLinecap="round" strokeLinejoin="round" />
      </mask>
      <image className="logo-light" href={light} {...image} />
      <image className="logo-dark" href={dark} {...image} />
    </svg>
  );
}
