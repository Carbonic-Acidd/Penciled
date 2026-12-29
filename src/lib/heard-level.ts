import type { RefObject } from 'react';

export const NOTHING_HEARD = -Infinity;
const FADE_MS = 450;

export const heardLevel = (heardAt: RefObject<number>, now: number) => Math.exp(-Math.max(0, now - heardAt.current) / FADE_MS);
