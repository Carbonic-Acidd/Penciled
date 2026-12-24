import { afterEach, expect, it, vi } from 'vitest';
import { startAutoUpdate } from './auto-update';

const sw = vi.hoisted(() => ({ needRefresh: () => {}, update: vi.fn(async () => {}) }));
const form = vi.hoisted(() => ({ unsaved: false }));

vi.mock('virtual:pwa-register', () => ({
  registerSW: (o: { onNeedRefresh: () => void }) => ((sw.needRefresh = o.onNeedRefresh), sw.update),
}));
vi.mock('../lib/router', () => ({ hasUnsavedChanges: () => form.unsaved }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('waits while a hidden tab has a form with unsaved changes, and reloads once they are gone', () => {
  vi.useFakeTimers();
  const listeners: (() => void)[] = [];
  vi.stubGlobal('document', { visibilityState: 'hidden', activeElement: null, querySelector: () => null, addEventListener: (_: string, l: () => void) => listeners.push(l) });
  form.unsaved = true;
  startAutoUpdate();
  sw.needRefresh();
  listeners.forEach((l) => l());
  expect(sw.update).not.toHaveBeenCalled();
  form.unsaved = false;
  listeners.forEach((l) => l());
  expect(sw.update).toHaveBeenCalledWith(true);
});
