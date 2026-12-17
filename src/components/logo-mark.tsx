// The pencil-p with its squiggle, cut from design/Polished Penciled Logo on Cream.png by `npm run icons`.
// Both are rendered and the theme's CSS shows one: on dark paper the outline is near-black so it still frames the pencil.
import light from './logo.png';
import dark from './logo-dark.png';

const LOGO_RATIO = 1.0598; // width / height, printed by `npm run icons`

export function LogoMark({ size = 28 }: { size?: number }) {
  const width = Math.round(size * LOGO_RATIO);
  return (
    <span className="logo-mark" aria-hidden>
      <img src={light} width={width} height={size} alt="" />
      <img src={dark} width={width} height={size} alt="" />
    </span>
  );
}
