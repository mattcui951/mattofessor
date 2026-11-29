import { describe, expect, it } from 'vitest';
import { aramStarters, GUARDIANS_BLADE, isAdFighter, setFromStats, startersFor } from '../starters';

const cleaver = { ad: 45, ap: 0 };
const trinity = { ad: 36 };
const riftmaker = { ap: 70 };
const liandry = { ad: 0, ap: 60 };
const heartsteel = {};

describe('Hextech ARAM starters', () => {
  it('knows an AD fighter by its tag and its core items', () => {
    expect(isAdFighter(['Fighter', 'Tank'], [cleaver, trinity])).toBe(true);
    // Mordekaiser: a fighter building ability power.
    expect(isAdFighter(['Fighter', 'Mage'], [riftmaker, liandry])).toBe(false);
    // A tank fighter building only health: no damage either way.
    expect(isAdFighter(['Tank', 'Fighter'], [heartsteel])).toBe(false);
    // A marksman is not a fighter.
    expect(isAdFighter(['Marksman'], [cleaver])).toBe(false);
    expect(isAdFighter(['Fighter'], [])).toBe(false);
  });

  it("puts Guardian's Blade first for an AD fighter, once", () => {
    expect(startersFor([1036, 1083], true)).toEqual([GUARDIANS_BLADE, 1036, 1083]);
    expect(startersFor([1036, GUARDIANS_BLADE], true)).toEqual([GUARDIANS_BLADE, 1036]);
    expect(startersFor([], true)).toEqual([GUARDIANS_BLADE]);
    expect(startersFor([1036, 1083], false)).toEqual([1036, 1083]);
  });
});

describe('a build’s starters', () => {
  const items: Record<number, { ad?: number; ap?: number }> = { 3071: { ad: 45 }, 3078: { ad: 36 }, 6653: { ap: 60 } };
  const build = (core: number[], starters: number[][]) => ({
    starters: starters.map((value) => ({ value })),
    items: core.map((value) => ({ value })),
    core: core.length,
  });

  it('adds the blade from the core items and the tags', () => {
    expect(aramStarters(build([3071, 3078], [[1036]]), ['Fighter'], (id) => items[id])).toEqual([GUARDIANS_BLADE, 1036]);
    expect(aramStarters(build([6653], [[1056]]), ['Fighter', 'Mage'], (id) => items[id])).toEqual([1056]);
    // No statistics' starters: the blade alone.
    expect(aramStarters(build([3071], []), ['Fighter'], (id) => items[id])).toEqual([GUARDIANS_BLADE]);
    // Static data not loaded yet: nothing known, nothing added.
    expect(aramStarters(build([3071], [[1036]]), ['Fighter'], () => undefined)).toEqual([1036]);
  });
});

describe('a new hand-written build', () => {
  it('starts from the statistics the page shows', () => {
    const stats = {
      starters: [{ value: [1036, 1083] }],
      boots: [{ value: 3006 }, { value: 3047 }],
      items: [3071, 3078, 6333, 3053, 3742, 6694, 3026].map((value) => ({ value })),
      core: 3,
    };
    const items: Record<number, { ad?: number }> = { 3071: { ad: 45 }, 3078: { ad: 36 } };
    expect(setFromStats(stats, ['Fighter'], (id) => items[id])).toEqual({
      name: '',
      starters: [GUARDIANS_BLADE, 1036, 1083],
      boots: [3006, 3047],
      items: [[3071], [3078], [6333], [3053], [3742]],
      situational: [6694, 3026],
      note: '',
    });
  });
});
