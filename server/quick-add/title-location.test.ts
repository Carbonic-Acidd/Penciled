import { describe, expect, it } from 'vitest';
import { splitLocation } from './title-location.js';

describe('splitLocation', () => {
  it('takes the place off the end of the title', () => {
    expect(splitLocation("Party at Nathan's house", "Nathan's house")).toEqual({ title: 'Party', location: "Nathan's house" });
    expect(splitLocation('party at nathans house', "Nathan's House")).toEqual({ title: 'party', location: 'nathans house' });
    expect(splitLocation('Lunch @ Tatte', 'Tatte')).toEqual({ title: 'Lunch', location: 'Tatte' });
    expect(splitLocation('Study in the library', 'library')).toEqual({ title: 'Study', location: 'the library' });
    expect(splitLocation('Drinks at The Burren', 'the burren', { atOnly: true })).toEqual({ title: 'Drinks', location: 'The Burren' });
    expect(splitLocation('Lunch with Sam at Tatte.', 'tatte')).toEqual({ title: 'Lunch with Sam', location: 'Tatte' });
  });

  it('leaves the title alone otherwise', () => {
    expect(splitLocation("Party at Nathan's house", null)).toBeNull();
    expect(splitLocation("Party at Nathan's house", 'Allston')).toBeNull();
    expect(splitLocation('Tatte', 'Tatte')).toBeNull();
    expect(splitLocation('at Tatte', 'Tatte')).toBeNull();
    expect(splitLocation('Lunch at Tatte with Sam', 'Tatte')).toBeNull();
    expect(splitLocation('Party', "Nathan's house")).toBeNull();
    expect(splitLocation('Party athome', 'home')).toBeNull();
    // Only after "at" or "@" when the place comes from the rule parser: "in" also ends names that aren't places.
    expect(splitLocation('Office hours in person', 'person', { atOnly: true })).toBeNull();
    expect(splitLocation('Lecture in Spanish', 'Spanish', { atOnly: true })).toBeNull();
  });
});
