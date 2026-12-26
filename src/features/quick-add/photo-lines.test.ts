import { describe, expect, it } from 'vitest';
import { findLines, SPREAD_LINES } from './photo-lines';

const WIDTH = 240;
const HEIGHT = 320;
type Box = { x: number; y: number; w: number; h: number };

function picture(shade: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let i = 0; i < WIDTH * HEIGHT; i++) data.fill(shade(i % WIDTH, Math.floor(i / WIDTH)), i * 4, i * 4 + 3);
  return { data, width: WIDTH, height: HEIGHT };
}

const isInside = ({ x, y, w, h }: Box, px: number, py: number) => px >= x && px < x + w && py >= y && py < y + h;
const written = (boxes: Box[], ink = 40, paper = 245) => picture((x, y) => (boxes.some((b) => isInside(b, x, y)) && x % 4 < 2 ? ink : paper));

const TITLE = { x: 24, y: 40, w: 150, h: 14 };
const DATE = { x: 24, y: 80, w: 100, h: 8 };
const PLACE = { x: 60, y: 200, w: 120, h: 8 };

describe('finding the lines of writing in a photo', () => {
  it('finds each line where it is, from the top down', () => {
    const lines = findLines(written([PLACE, TITLE, DATE]));
    expect(lines).toHaveLength(3);
    [TITLE, DATE, PLACE].forEach((box, i) => {
      expect(lines[i].x).toBeCloseTo((box.x / WIDTH) * 100, -0.5);
      expect(lines[i].y).toBeCloseTo((box.y / HEIGHT) * 100, -0.5);
      expect(lines[i].w).toBeCloseTo((box.w / WIDTH) * 100, -0.5);
      expect(lines[i].h).toBeCloseTo((box.h / HEIGHT) * 100, -0.5);
    });
  });
  it('finds light writing on a dark board', () => {
    expect(findLines(written([TITLE, DATE, PLACE], 235, 30))).toHaveLength(3);
  });
  it('keeps two columns apart', () => {
    const columns = [40, 90].flatMap((y) => [{ x: 10, y, w: 80, h: 8 }, { x: 140, y, w: 80, h: 8 }]);
    expect(findLines(written(columns))).toHaveLength(4);
  });
  it.each([
    ['a blank page', picture(() => 250)],
    ['a picture with no writing', picture((x, y) => ((x * 7919 + y * 104729) % 97) * 2.6)],
    ['a ruled line and an edge', picture((x, y) => (y === 100 || x < 30 ? 60 : 240))],
    ['one word', written([DATE])],
  ])('spreads the marks down %s', (_, image) => {
    expect(findLines(image)).toBe(SPREAD_LINES);
  });
});
