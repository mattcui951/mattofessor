import { describe, expect, it } from 'vitest';
import {
  assistBuilds,
  assistItems,
  availableSpans,
  buildsInto,
  changeDir,
  compsWithItem,
  compsWithUnit,
  costsOf,
  daysBetween,
  filterAugments,
  filterItems,
  filterUnits,
  fitBuild,
  fitOf,
  kindsOf,
  movers,
  patchBoundaries,
  pickPlace,
  sortAugments,
  sortStats,
  tftPath,
  tftRouteFrom,
  bestTraitPlace,
} from '../tft-stats';
import type { TftAugmentStat, TftComp, TftHistory, TftItemStat, TftSet, TftUnitStat } from '../tft';

const name = (kind: string, id: string) => ({ DA_Olaf: 'Olaf', DA_Sett: 'Sett', DA_Pent: 'Pentakill', DA_BF: 'Bloodthirster', DA_Bow: 'Recurve Bow' })[id] ?? '';

const set: Pick<TftSet, 'items'> = {
  items: [
    { item: 'DA_Component_Bow', kind: 'component' },
    { item: 'DA_Component_Rod', kind: 'component' },
    { item: 'DA_Component_Sword', kind: 'component' },
    { item: 'DA_Guinsoo', kind: 'item', recipe: ['DA_Component_Bow', 'DA_Component_Rod'] },
    { item: 'DA_Edge', kind: 'item', recipe: ['DA_Component_Sword', 'DA_Component_Sword'] },
    { item: 'DA_Kraken', kind: 'item', recipe: ['DA_Component_Bow', 'DA_Component_Sword'] },
  ],
};

const unit = (o: Partial<TftUnitStat>): TftUnitStat => ({ unit: 'DA_X', cost: 1, avgPlace: 4, top1: 0.1, top4: 0.5, playRate: 0.01, boards: 1, change: 0, ranked: true, traits: [], items: [], builds: [], ...o });

describe('sortStats', () => {
  const rows = [unit({ unit: 'a', avgPlace: 3.5, change: 0.1 }), unit({ unit: 'b', avgPlace: 3.2, change: -0.2 }), unit({ unit: 'c', avgPlace: 2.0, ranked: false }), unit({ unit: 'd', avgPlace: 3.9, change: null })];
  it('puts ranked rows first and the lowest place first', () => {
    expect(sortStats(rows, 'place').map((r) => r.unit)).toEqual(['b', 'a', 'd', 'c']);
  });
  it('orders by change, most improved first, unknown last among ranked', () => {
    expect(sortStats(rows, 'change').map((r) => r.unit)).toEqual(['b', 'a', 'd', 'c']);
  });
  it('orders by play rate and top 4', () => {
    const r = [unit({ unit: 'a', playRate: 0.01, top4: 0.7 }), unit({ unit: 'b', playRate: 0.03, top4: 0.5 })];
    expect(sortStats(r, 'playRate')[0].unit).toBe('b');
    expect(sortStats(r, 'top4')[0].unit).toBe('a');
  });
  it('does not change its input', () => {
    const copy = [...rows];
    sortStats(rows, 'place');
    expect(rows).toEqual(copy);
  });
});

describe('filters', () => {
  const units = [unit({ unit: 'DA_Olaf', cost: 1, traits: ['DA_Pent'] }), unit({ unit: 'DA_Sett', cost: 4, items: [{ item: 'DA_BF', share: 1, avgPlace: 3, n: 5 }] })];
  it('lists the costs present', () => expect(costsOf([...units, unit({ cost: 7 })])).toEqual([1, 4, 7]));
  it('filters units by cost, name, trait and item', () => {
    expect(filterUnits(units, [4], '', name).map((u) => u.unit)).toEqual(['DA_Sett']);
    expect(filterUnits(units, [], 'penta', name).map((u) => u.unit)).toEqual(['DA_Olaf']);
    expect(filterUnits(units, [], 'blood', name).map((u) => u.unit)).toEqual(['DA_Sett']);
    expect(filterUnits(units, [1, 4], 'nope', name)).toEqual([]);
  });
  it('filters items by kind and holder name', () => {
    const items = [
      { item: 'DA_BF', kind: 'item', holders: [{ unit: 'DA_Olaf', share: 1, avgPlace: 3, n: 1 }] },
      { item: 'DA_Emb', kind: 'emblem', holders: [] },
    ] as unknown as TftItemStat[];
    expect(kindsOf(items)).toEqual(['item', 'emblem']);
    expect(filterItems(items, 'emblem', '', name).map((i) => i.item)).toEqual(['DA_Emb']);
    expect(filterItems(items, 'all', 'olaf', name).map((i) => i.item)).toEqual(['DA_BF']);
  });
  it('filters and sorts augments, with pick slots', () => {
    const a = (id: string, tier: TftAugmentStat['tier'], avgPlace: number, share: number, ranked = true): TftAugmentStat => ({ augment: id, tier, byPick: [{ pick: 2, avgPlace: 3, n: 4 }], avgPlace, share, n: 10, ranked });
    const rows = [a('s', 'silver', 4, 0.1), a('g', 'gold', 3, 0.05), a('p', 'prismatic', 2, 0.2, false)];
    expect(filterAugments(rows, ['gold', 'silver'], '', name).map((r) => r.augment)).toEqual(['s', 'g']);
    expect(sortAugments(rows, 'place').map((r) => r.augment)).toEqual(['g', 's', 'p']);
    expect(sortAugments(rows, 'share').map((r) => r.augment)).toEqual(['s', 'g', 'p']);
    expect(pickPlace(rows[0], 2)).toEqual({ avgPlace: 3, n: 4 });
    expect(pickPlace(rows[0], 1)).toBeUndefined();
  });
  it('reads the direction of a change', () => {
    expect(changeDir(-0.1)).toBe('better');
    expect(changeDir(0.1)).toBe('worse');
    expect(changeDir(0)).toBe('flat');
    expect(changeDir(null)).toBe('none');
  });
});

describe('Item Assistant', () => {
  it('knows what a component builds into', () => expect(buildsInto(set, 'DA_Component_Bow')).toEqual(['DA_Guinsoo', 'DA_Kraken']));
  it('fits a single item', () => {
    expect(fitOf('DA_Guinsoo', ['DA_Guinsoo'], set)).toBe('have');
    expect(fitOf('DA_Guinsoo', ['DA_Component_Bow', 'DA_Component_Rod'], set)).toBe('craft');
    expect(fitOf('DA_Guinsoo', ['DA_Component_Rod'], set)).toBe('part');
    expect(fitOf('DA_Guinsoo', ['DA_Component_Sword'], set)).toBe('none');
    expect(fitOf('DA_Edge', ['DA_Component_Sword'], set)).toBe('part');
    expect(fitOf('DA_Edge', ['DA_Component_Sword', 'DA_Component_Sword'], set)).toBe('craft');
  });
  it('filters and ranks the item list', () => {
    const rows = [{ item: 'DA_Edge' }, { item: 'DA_Guinsoo' }, { item: 'DA_Kraken' }];
    expect(assistItems(rows, [], set).map((x) => x.row.item)).toEqual(['DA_Edge', 'DA_Guinsoo', 'DA_Kraken']);
    const r = assistItems(rows, ['DA_Component_Bow', 'DA_Component_Rod'], set);
    expect(r.map((x) => [x.row.item, x.fit])).toEqual([
      ['DA_Guinsoo', 'craft'],
      ['DA_Kraken', 'part'],
    ]);
  });
  it('uses each held piece once in a build', () => {
    const f = fitBuild(['DA_Guinsoo', 'DA_Kraken', 'DA_Edge'], ['DA_Component_Bow', 'DA_Component_Rod', 'DA_Component_Sword'], set);
    expect(f.fits).toEqual(['craft', 'part', 'none']);
    expect(f.score).toBe(3);
  });
  it('counts a held completed item and drops builds that do not fit', () => {
    const builds = [{ items: ['DA_Edge', 'DA_Kraken', 'DA_Guinsoo'] }, { items: ['DA_Edge', 'DA_Edge', 'DA_Edge'] }];
    const r = assistBuilds(builds, ['DA_Guinsoo'], set);
    expect(r).toHaveLength(1);
    expect(r[0].fits).toEqual(['none', 'none', 'have']);
    expect(assistBuilds(builds, ['DA_Component_Rod'], set)).toHaveLength(1);
    expect(assistBuilds(builds, [], set)).toHaveLength(2);
  });
});

describe('comps of a unit or an item', () => {
  const comp = (id: string, ranked: boolean, boards: number, extra: Partial<TftComp> = {}): TftComp =>
    ({ id, ranked, boards, avgPlace: 4, carry: 'DA_Olaf', keyUnits: [{ unit: 'DA_Olaf', share: 0.5, stars: [], items: 1, avgPlace: 3, top4: 0.5 }], builds: [], itemHolders: [], ...extra }) as unknown as TftComp;
  it('lists the comps with a unit, ranked and most played first', () => {
    const r = compsWithUnit([comp('small', false, 9000), comp('a', true, 100), comp('b', true, 300)], 'DA_Olaf');
    expect(r.map((x) => x.comp.id)).toEqual(['b', 'a', 'small']);
    expect(compsWithUnit([comp('a', true, 1)], 'DA_Sett')).toEqual([]);
  });
  it('lists the comps that build an item', () => {
    const holders = (n: number) => [{ kind: 'item', item: 'DA_BF', holders: [{ unit: 'DA_Olaf', boards: n, avgPlace: 3, top1: 0, top4: 0 }] }];
    const r = compsWithItem([comp('a', true, 1, { itemHolders: holders(50) }), comp('b', true, 1, { itemHolders: holders(80) }), comp('c', true, 1)], 'DA_BF');
    expect(r.map((x) => x.comp.id)).toEqual(['b', 'a']);
    expect(r[0].holder).toBe('DA_Olaf');
  });
  it('orders traits by their best ranked breakpoint', () => {
    expect(bestTraitPlace({ levels: [{ avgPlace: 3, ranked: false }, { avgPlace: 4, ranked: true }, { avgPlace: 3.5, ranked: true }] })).toBe(3.5);
    expect(bestTraitPlace({ levels: [] })).toBe(Infinity);
  });
});

describe('history', () => {
  const day = (date: string, patch: string, units: Record<string, [number, number | null, number | null]>, comps = {}) => ({ date, patch, units, comps });
  const h = {
    schema: 1,
    region: 'cn',
    tier: 'all',
    fetchedAt: '',
    rows: [],
    from: '2026-12-01',
    to: '2026-12-08',
    days: [
      day('2026-12-01', '16.23', { a: [4, 0.02, null], b: [3, 0.02, null] }),
      day('2026-12-05', '16.23', { a: [3.8, 0.02, null], b: [3.1, 0.02, null] }),
      day('2026-12-06', '16.24', { a: [3.6, 0.03, null], b: [3.4, 0.01, null], c: [3, 0.01, null] }),
      day('2026-12-08', '16.24', { a: [3.5, 0.03, 100], b: [3.6, 0.01, 90], c: [3, 0.01, 90] }),
    ],
  } as unknown as TftHistory;
  it('counts days between dates', () => expect(daysBetween('2026-12-01', '2026-12-08')).toBe(7));
  it('offers only the spans the history covers', () => {
    expect(availableSpans(h)).toEqual([3, 7]);
    expect(availableSpans(undefined)).toEqual([]);
    expect(availableSpans({ ...h, days: [h.days[3]] } as TftHistory)).toEqual([]);
  });
  it('finds risers and fallers over a span', () => {
    const m = movers(h, 'units', 3)!;
    expect(m.from).toBe('2026-12-05');
    expect(m.risers.map((x) => x.id)).toEqual(['a']);
    expect(m.fallers.map((x) => x.id)).toEqual(['b']);
    expect(m.risers[0].delta).toBeCloseTo(-0.3);
    expect(m.risers[0].patchChange).toBe(true);
  });
  it('leaves out ids played less than the floor', () => {
    const m = movers(h, 'units', 3, 0.02)!;
    expect(m.fallers).toEqual([]);
    expect(m.risers.map((x) => x.id)).toEqual(['a']);
  });
  it('returns null for a span longer than the history, and for comps without days', () => {
    expect(movers(h, 'units', 14)).toBeNull();
    expect(movers(h, 'comps', 3)).toBeNull();
  });
  it('finds patch boundaries', () => {
    expect(patchBoundaries([{ patch: '1' }, { patch: '1' }, { patch: '2' }])).toEqual([{ index: 2, patch: '2' }]);
    expect(patchBoundaries([{ patch: '1' }])).toEqual([]);
  });
});

describe('routes', () => {
  it('parses every page', () => {
    expect(tftRouteFrom('tft/comps/16.24/master/DA_X~Y')).toEqual({ name: 'tftComps', patch: '16.24', tier: 'master', comp: 'DA_X~Y' });
    expect(tftRouteFrom('#/tft/units/16.24/all/DA_Olaf19')).toEqual({ name: 'tftUnits', patch: '16.24', tier: 'all', unit: 'DA_Olaf19' });
    expect(tftRouteFrom('#/tft/items/16.24/all')).toEqual({ name: 'tftItems', patch: '16.24', tier: 'all', item: undefined });
    expect(tftRouteFrom('tft/traits')).toEqual({ name: 'tftTraits', patch: undefined, tier: undefined });
    expect(tftRouteFrom('tft/augments/16.24/diamond')).toEqual({ name: 'tftAugments', patch: '16.24', tier: 'diamond' });
    expect(tftRouteFrom('tft/trends/master/comps/a%7Eb')).toEqual({ name: 'tftTrends', tier: 'master', kind: 'comps', id: 'a~b' });
    expect(tftRouteFrom('tft/trends/master')).toEqual({ name: 'tftTrends', tier: 'master', kind: undefined, id: undefined });
    expect(tftRouteFrom('tft')).toMatchObject({ name: 'tftComps' });
    expect(tftRouteFrom('tft/unknown/x')).toMatchObject({ name: 'tftComps' });
  });
  it('writes and reads back', () => {
    expect(tftPath({ name: 'tftUnits', patch: '16.24', tier: 'all', unit: 'DA_Olaf19' })).toBe('#/tft/units/16.24/all/DA_Olaf19');
    expect(tftPath({ name: 'tftTraits' })).toBe('#/tft/traits');
    expect(tftPath({ name: 'tftTrends', tier: 'all' })).toBe('#/tft/trends/all');
    expect(tftPath({ name: 'tftTrends', tier: 'all', kind: 'comps', id: 'a~b+c' })).toBe('#/tft/trends/all/comps/a~b%2Bc');
    const r = { name: 'tftTrends', tier: 'all', kind: 'comps', id: 'a~b+c' } as const;
    expect(tftRouteFrom(tftPath(r))).toEqual(r);
    const u = { name: 'tftItems', patch: '16.24', tier: 'gold_emerald', item: 'DA_X' } as const;
    expect(tftRouteFrom(tftPath(u))).toEqual(u);
  });
});
