export type PhotoLine = { x: number; y: number; w: number; h: number };
type Pixels = { data: Uint8ClampedArray; width: number; height: number };
type Run = { left: number; right: number; top: number; bottom: number };

export const SPREAD_LINES: PhotoLine[] = [
  { x: 14, y: 14, w: 60, h: 6 }, { x: 14, y: 32, w: 46, h: 5 }, { x: 16, y: 50, w: 64, h: 5 }, { x: 14, y: 68, w: 52, h: 5 },
];

const LONG_SIDE = 320;
const CONTRAST = 24;
const MIN_LINES = 2;
const WORD_GAP = 0.05;
const MIN_WIDTH = 0.12;
const MAX_HEIGHT = 0.14;
const MIN_ROWS = 3;
const MIN_STROKES = 6;
const MIN_DENSITY = 0.12;

function runsInRow({ data, width }: Pixels, y: number): Run[] {
  const runs: Run[] = [];
  const gray = (x: number) => {
    const i = (y * width + x) * 4;
    return data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
  };
  let left = 0;
  let right = -Infinity;
  let strokes = 0;
  const close = () => {
    const length = right - left;
    if (strokes >= MIN_STROKES && length > width * MIN_WIDTH && strokes / length > MIN_DENSITY) runs.push({ left, right, top: y, bottom: y });
  };
  let before = gray(0);
  for (let x = 1; x < width; x++) {
    const now = gray(x);
    if (Math.abs(now - before) > CONTRAST) {
      if (x - right > width * WORD_GAP) {
        close();
        left = x;
        strokes = 0;
      }
      right = x;
      strokes++;
    }
    before = now;
  }
  close();
  return runs;
}

function isSameLine(line: Run, run: Run): boolean {
  const shared = Math.min(line.right, run.right) - Math.max(line.left, run.left);
  return run.top - line.bottom <= 1 && shared > 0.5 * Math.min(line.right - line.left, run.right - run.left);
}

export function findLines(pixels: Pixels): PhotoLine[] {
  const { width, height } = pixels;
  const found: Run[] = [];
  for (let y = 0; y < height; y++) {
    for (const run of runsInRow(pixels, y)) {
      const line = found.find((l) => isSameLine(l, run));
      if (!line) found.push(run);
      else Object.assign(line, { left: Math.min(line.left, run.left), right: Math.max(line.right, run.right), bottom: y });
    }
  }
  const lines = found.flatMap(({ left, right, top, bottom }) => {
    const w = right - left;
    const h = bottom - top + 1;
    if (h < MIN_ROWS || h > height * MAX_HEIGHT || w < h * 2) return [];
    return [{ x: (left / width) * 100, y: (top / height) * 100, w: (w / width) * 100, h: (h / height) * 100 }];
  });
  return lines.length < MIN_LINES ? SPREAD_LINES : lines;
}

export function linesIn(img: HTMLImageElement): PhotoLine[] {
  const scale = LONG_SIDE / Math.max(img.naturalWidth, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  try {
    const paper = canvas.getContext('2d')!;
    paper.drawImage(img, 0, 0, canvas.width, canvas.height);
    return findLines(paper.getImageData(0, 0, canvas.width, canvas.height));
  } catch {
    return SPREAD_LINES;
  }
}
