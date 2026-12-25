import { describe, expect, it } from 'vitest';
import { trackEdits } from './edited-fields';

const loaded = { title: 'Lab', start: '10:00', end: '11:00', weekdays: [1, 3] };

describe('trackEdits', () => {
  it('sends only the fields that differ from what was loaded', () => {
    expect(trackEdits(loaded)({ ...loaded, title: 'Lab 2', weekdays: [1, 3] })).toEqual({ title: 'Lab 2' });
    expect(trackEdits(loaded)({ ...loaded, weekdays: [1] })).toEqual({ weekdays: [1] });
    expect(trackEdits(loaded)({ ...loaded })).toEqual({});
  });

  it('sends a field again once it was sent, so putting the old value back is saved too', () => {
    const edits = trackEdits(loaded);
    edits({ ...loaded, title: 'Lab 2' });
    expect(edits(loaded)).toEqual({ title: 'Lab' });
  });

  it('sends fields that must agree together', () => {
    expect(trackEdits(loaded)({ ...loaded, end: '12:00' }, ['start', 'end'])).toEqual({ start: '10:00', end: '12:00' });
    expect(trackEdits(loaded)({ ...loaded, title: 'Lab 2' }, ['start', 'end'])).toEqual({ title: 'Lab 2' });
  });
});
