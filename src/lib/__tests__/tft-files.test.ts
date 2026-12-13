import { describe, expect, it } from 'vitest';
import { availableRegions, bracketFor, historyPath, ratesAreBoards, readStoredRegion, resolveRegion, series, setPath, statsPath, tierEntry, type TftHistory, type TftIndex, type TftSet, type TftStats } from '../tft';
import stats from '../../dev/tft-stats-sample.json';
import setSample from '../../dev/tft-set-sample.json';
import history from '../../dev/tft-history-sample.json';

const index: TftIndex = {
  schema: 1,
  current: '16.24',
  updatedAt: 'x',
  history: { cn: { all: { file: 'history/cn/all.json', from: '2026-12-10', to: '2026-12-12', days: 3 } } },
  patches: [
    {
      patch: '16.24',
      set: 19,
      setData: { file: '16.24/set.json' },
      ddVersion: '16.24.1',
      sources: { cn: { statDate: 'd', fetchedAt: 'f', tiers: { all: { file: '16.24/cn/all.json', boards: 1, comps: 1, ranked: 1, rankFloor: 1, stats: { file: '16.24/cn/all.stats.json', units: 1, items: 1, traits: 1, augments: 1 } }, master: { file: '16.24/cn/master.json', boards: 1, comps: 1, ranked: 1, rankFloor: 1 } } } },
    },
    { patch: '16.23', set: 19, ddVersion: '16.23.1', sources: {} },
  ],
};

describe('file paths in the index', () => {
  it('finds statistics, set data and history, and nothing for what the index does not list', () => {
    expect(statsPath(index, '16.24', 'cn', 'all')).toBe('16.24/cn/all.stats.json');
    expect(statsPath(index, '16.24', 'cn', 'master')).toBeUndefined();
    expect(statsPath(index, '16.23', 'cn', 'all')).toBeUndefined();
    expect(statsPath(null, '16.24', 'cn', 'all')).toBeUndefined();
    expect(setPath(index, '16.24')).toBe('16.24/set.json');
    expect(setPath(index, '16.23')).toBeUndefined();
    expect(historyPath(index, 'cn', 'all')).toBe('history/cn/all.json');
    expect(historyPath(index, 'cn', 'master')).toBeUndefined();
    expect(historyPath({ ...index, history: undefined }, 'cn', 'all')).toBeUndefined();
  });
});

const riotTier = (boards: number, comps: number) => ({ master: { file: 'f', boards, comps, ranked: comps, rankFloor: 150, stats: { file: 'f.stats', units: 1, items: 1, traits: 1, augments: 0 } } });
const riotSrc = (boards: number, comps: number) => ({ source: 'riot', statDate: 'd', fetchedAt: 'f', matches: 10, bracketBasis: 'b', tiers: riotTier(boards, comps) });
const withRiot = (flags?: Record<string, boolean>): TftIndex => ({
  ...index,
  flags,
  patches: [{ ...index.patches[0], sources: { ...index.patches[0].sources, kr: riotSrc(2590, 0), euw: riotSrc(2576, 4), na: riotSrc(1999, 2), riot: riotSrc(7651, 3) } }, index.patches[1]],
});

describe('regions', () => {
  it('reads paths per region', () => {
    const i = withRiot();
    expect(statsPath(i, '16.24', 'riot', 'master')).toBe('f.stats');
    expect(statsPath(i, '16.24', 'riot', 'all')).toBeUndefined();
    expect(statsPath(i, '16.24', 'cn', 'master')).toBeUndefined();
    expect(tierEntry(i, '16.24', 'euw', 'master')?.boards).toBe(2576);
    expect(tierEntry(i, '16.23', 'euw', 'master')).toBeUndefined();
    expect(historyPath({ ...i, history: { ...i.history, riot: { master: { file: 'h', from: 'a', to: 'b', days: 1 } } } }, 'riot', 'master')).toBe('h');
    expect(historyPath(i, 'riot', 'master')).toBeUndefined();
  });
  it('hides Riot regions from players unless the kill switch is on, and then needs 2000 boards and a comp', () => {
    expect(availableRegions(null, true)).toEqual(['cn']);
    expect(availableRegions(withRiot(), false)).toEqual(['cn']);
    expect(availableRegions(withRiot({ riotRegions: false }), false)).toEqual(['cn']);
    // kr has no comps, na is under 2000 boards
    expect(availableRegions(withRiot({ riotRegions: true }), false)).toEqual(['cn', 'euw', 'riot']);
  });
  it('shows every listed Riot region to the admin, whatever its size', () => {
    expect(availableRegions(withRiot(), true)).toEqual(['cn', 'kr', 'euw', 'na', 'riot']);
    expect(availableRegions(index, true)).toEqual(['cn']);
  });
  it('falls back to CN when the stored region is not on offer', () => {
    expect(resolveRegion('euw', ['cn', 'euw'])).toBe('euw');
    expect(resolveRegion('euw', ['cn'])).toBe('cn');
    expect(resolveRegion(null, ['cn', 'euw'])).toBe('cn');
    expect(resolveRegion('', ['cn'])).toBe('cn');
  });
  it('reads the stored region safely', () => {
    expect(readStoredRegion({ getItem: () => 'kr' })).toBe('kr');
    expect(readStoredRegion({ getItem: () => '../x' })).toBeNull();
    expect(readStoredRegion({ getItem: () => null })).toBeNull();
    expect(readStoredRegion({ getItem: () => { throw new Error('denied'); } })).toBeNull();
    expect(readStoredRegion(undefined)).toBeNull();
  });
  it('Riot regions have the master bracket only', () => {
    expect(bracketFor('kr', 'all')).toBe('master');
    expect(bracketFor('cn', 'diamond')).toBe('diamond');
  });
  it('tells board shares from appearance shares by the file', () => {
    expect(ratesAreBoards({ rateKinds: { 'units.playRate': 'boards' } }, 'units')).toBe(true);
    expect(ratesAreBoards({ rateKinds: { 'units.playRate': 'appearances' } }, 'units')).toBe(false);
    expect(ratesAreBoards({ rateKinds: {} }, 'items')).toBe(false);
    expect(ratesAreBoards(undefined, 'items')).toBe(false);
  });
});

describe('history series', () => {
  const h = history as unknown as TftHistory;
  it('lists one value per day for a unit, oldest first, skipping days without it', () => {
    const unit = Object.keys(h.days.at(-1)!.units)[0];
    const s = series(h, 'units', unit);
    expect(s.length).toBeGreaterThan(1);
    expect(s.map((x) => x.date)).toEqual([...s.map((x) => x.date)].sort());
    expect(s[0].value).toBe(h.days.find((d) => d.date === s[0].date)!.units[unit][0]);
    expect(series(h, 'units', unit, 1)[0].value).toBe(h.days.find((d) => d.date === s[0].date)!.units[unit][1]);
    expect(series(h, 'units', 'DA_Nobody')).toEqual([]);
  });
  it('comps only exist for the newest day', () => {
    const id = Object.keys(h.days.at(-1)!.comps)[0];
    expect(series(h, 'comps', id)).toHaveLength(1);
  });
});

describe('the committed samples follow the types', () => {
  it('stats: every augment has average place and pick share only', () => {
    const s = stats as unknown as TftStats;
    expect(s.units.length).toBeGreaterThan(10);
    for (const a of s.augments) {
      expect(Object.keys(a).sort()).toEqual(['augment', 'avgPlace', 'byPick', 'n', 'ranked', 'share', 'tier']);
      for (const p of a.byPick) expect(Object.keys(p).sort()).toEqual(['avgPlace', 'n', 'pick']);
    }
    expect(s.rateKinds['units.playRate']).toBe('appearances');
  });
  it('set: recipes are two components', () => {
    const s = setSample as unknown as TftSet;
    expect(s.items.filter((i) => i.recipe).every((i) => i.recipe!.length === 2)).toBe(true);
    expect(s.units.every((u) => u.cost >= 1)).toBe(true);
  });
});
