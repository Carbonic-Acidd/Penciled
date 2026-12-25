import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { LogoMark } from './logo-mark';

it('renders without a browser and leaves the choice of logo file to the theme’s CSS', () => {
  for (const drawSquiggle of [false, true])
    expect(renderToStaticMarkup(createElement(LogoMark, { size: 80, drawSquiggle }))).not.toMatch(/\.(webp|png)/);
});
