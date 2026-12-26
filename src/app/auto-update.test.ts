import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startAutoUpdate } from './auto-update';

const sw = vi.hoisted(() => ({ needRefresh: () => {}, needReload: () => {}, update: vi.fn(async () => {}) }));
const form = vi.hoisted(() => ({ unsaved: false }));

vi.mock('virtual:pwa-register', () => ({
  registerSW: (o: { onNeedRefresh: () => void; onNeedReload: () => void }) => {
    sw.needRefresh = o.onNeedRefresh;
    sw.needReload = o.onNeedReload;
    return sw.update;
  },
}));
vi.mock('../lib/router', () => ({ hasUnsavedChanges: () => form.unsaved }));

const page = { visibilityState: 'visible', activeElement: null, open: null as object | null, fields: [] as { value: string }[], listeners: [] as (() => void)[] };
const reload = vi.fn();
const turn = (state: 'visible' | 'hidden') => {
  page.visibilityState = state;
  page.listeners.forEach((l) => l());
};

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(page, { visibilityState: 'visible', open: null, fields: [], listeners: [] });
  form.unsaved = false;
  vi.stubGlobal('document', Object.assign(page, { querySelector: () => page.open, querySelectorAll: () => page.fields, addEventListener: (_: string, l: () => void) => page.listeners.push(l) }));
  vi.stubGlobal('location', { reload });
  startAutoUpdate();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('never swaps in a new version while the app is in view, and does once it is out of sight', () => {
  sw.needRefresh();
  vi.advanceTimersByTime(60_000);
  expect(sw.update).not.toHaveBeenCalled();
  turn('hidden');
  expect(sw.update).toHaveBeenCalledOnce();
  sw.needReload();
  expect(reload).toHaveBeenCalledOnce();
});

it('holds the reload when the app is back in view, or another tab switched versions, until it is next out of sight', () => {
  sw.needRefresh();
  sw.needReload();
  expect(reload).not.toHaveBeenCalled();
  turn('hidden');
  expect(reload).toHaveBeenCalledOnce();
});

it('waits while a hidden app has unsaved changes or something open, so coming back finds it as it was', () => {
  form.unsaved = true;
  sw.needRefresh();
  turn('hidden');
  expect(sw.update).not.toHaveBeenCalled();
  form.unsaved = false;
  page.open = {};
  turn('visible');
  turn('hidden');
  expect(sw.update).not.toHaveBeenCalled();
  page.open = null;
  page.fields = [{ value: '' }, { value: 'half a sentence' }];
  turn('visible');
  turn('hidden');
  expect(sw.update).not.toHaveBeenCalled();
  page.fields = [{ value: '' }];
  turn('visible');
  turn('hidden');
  expect(sw.update).toHaveBeenCalledOnce();
});
