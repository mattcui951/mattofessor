import { describe, expect, it } from 'vitest';
import { baseline, compLineup, compName, compUnitItems, comparePatch, heat, isStale, levelPlan, modalStar, searchComps, sortComps, STALE_MS, tierLetter, type NameOf, type TftComp } from '../tft';
import { templateKind } from '../tft-guide';

const NAMES: Record<string, string> = {
  DA_Kobuko19: 'Kobuko',
  DA_Teemo19: 'Teemo',
  DA_GlitterBomb19: 'Glitter Bomb',
  DA_Choreographer19: 'Choreographer',
  DA_Rabadon: "Rabadon's Deathcap",
  DA_Aug1: 'Cybernetic Uplink',
};
const nameOf: NameOf = (_k, id) => NAMES[id] ?? '';

function comp(over: Partial<TftComp> = {}): TftComp {
  return {
    id: 'c',
    tier: 'all',
    carry: 'DA_Kobuko19',
    traits: [{ id: 'DA_GlitterBomb19', count: 5, breakpoint: 5, step: 4, steps: 4 }],
    boards: 1000,
    playRate: 0.01,
    avgPlace: 3.5,
    ci95: 0.1,
    top1: 0.1,
    top4: 0.5,
    levels: [
      { level: 8, boards: 300, avgPlace: 3.5, share: 0.3 },
      { level: 9, boards: 700, avgPlace: 3.4, share: 0.7 },
    ],
    keyUnits: [{ unit: 'DA_Kobuko19', share: 1, stars: [0.5, 0.4, 0.1], items: 2, avgPlace: 3.5, top4: 0.5 }],
    builds: [],
    hiddenBuilds: 0,
    augments: [],
    unitItems: [],
    itemHolders: [],
    byLevel: [],
    unknownRows: [],
    ranked: true,
    ...over,
  };
}

describe('compLineup', () => {
  it('moves assigned and suggested holders forward, preserving order and core/flex within each group', () => {
    const build = {
      core: ['Front', 'Support', 'Middle', 'Carry'],
      flex: ['Reserve', 'FlexSupport', 'Assist'],
      carryItems: ['ItemA', 'ItemA', 'ItemB', 'ItemC'],
      assist: { unit: 'Assist', items: ['ItemD'] },
      minorTraits: [],
      boards: 100, avgPlace: 3, ci95: 0.1, top1: 0.2, top4: 0.6,
      components: { list: [], notCrafted: [] },
    };
    const lineup = comp({
      carry: 'Carry',
      unitItems: [
        { unit: 'Carry', items: [{ id: 'Ignored', boards: 500, avgPlace: 2 }] },
        { unit: 'Support', items: [
          { id: 'Fourth', boards: 10, avgPlace: 2 },
          { id: 'First', boards: 90, avgPlace: 4 },
          { id: 'Third', boards: 30, avgPlace: 3 },
          { id: 'Second', boards: 60, avgPlace: 3 },
        ] },
        { unit: 'FlexSupport', items: [{ id: 'ItemE', boards: 20, avgPlace: 3 }] },
        { unit: 'OutsideLineup', items: [{ id: 'Unused', boards: 30, avgPlace: 3 }] },
      ],
    });
    expect(compLineup(lineup, build)).toEqual([
      { u: 'Carry', core: true, items: ['ItemA', 'ItemA', 'ItemB'], suggested: false },
      { u: 'Assist', core: false, items: ['ItemD'], suggested: false },
      { u: 'Support', core: true, items: ['First', 'Second', 'Third'], suggested: true },
      { u: 'FlexSupport', core: false, items: ['ItemE'], suggested: true },
      { u: 'Front', core: true, items: [], suggested: false },
      { u: 'Middle', core: true, items: [], suggested: false },
      { u: 'Reserve', core: false, items: [], suggested: false },
    ]);
    expect(build.core).toEqual(['Front', 'Support', 'Middle', 'Carry']);
  });

  it('falls back to suggestions for an empty assignment and when only key units are available', () => {
    const baseline = comp();
    const carry = baseline.carry;
    const lineup = comp({
      keyUnits: [{ ...baseline.keyUnits[0], unit: 'Other' }, ...baseline.keyUnits],
      unitItems: [{ unit: carry, items: [{ id: 'ItemA', boards: 80, avgPlace: 3 }] }],
    });
    expect(compLineup(lineup)).toEqual([
      { u: carry, core: true, items: ['ItemA'], suggested: true },
      { u: 'Other', core: true, items: [], suggested: false },
    ]);
    const builds = [{
      core: [carry], flex: [], carryItems: [], minorTraits: [],
      boards: 100, avgPlace: 3, ci95: 0, top1: 0.2, top4: 0.6,
      components: { list: [], notCrafted: [] },
    }];
    expect(compUnitItems({ ...lineup, builds }, carry)).toEqual(['ItemA']);
  });
});

describe('tierLetter', () => {
  it('grades by the pessimistic place against the baseline', () => {
    expect(tierLetter(2.0, 0.05, 3.5)).toBe('S');
    expect(tierLetter(2.9, 0.05, 3.5)).toBe('A');
    expect(tierLetter(3.5, 0.05, 3.5)).toBe('B');
    expect(tierLetter(4.0, 0.05, 3.5)).toBe('C');
    expect(tierLetter(4.9, 0.05, 3.5)).toBe('D');
  });
  it('lets noise cost a letter', () => {
    expect(tierLetter(2.45, 0.05, 3.5)).toBe('S');
    expect(tierLetter(2.45, 0.2, 3.5)).toBe('A');
  });
  it('gives no letter below the floor', () => {
    expect(tierLetter(1.0, 0.5, 3.5, false)).toBeNull();
  });
});

describe('baseline', () => {
  it('weights ranked comps by boards', () => {
    const b = baseline([comp({ avgPlace: 2, boards: 100 }), comp({ avgPlace: 4, boards: 300 }), comp({ avgPlace: 1, boards: 9999, ranked: false })]);
    expect(b).toBeCloseTo(3.5);
  });
  it('falls back to 4.5 with no ranked comp', () => {
    expect(baseline([comp({ ranked: false })])).toBe(4.5);
  });
});

describe('levelPlan', () => {
  it('is fast 9 when most boards end on 9', () => {
    expect(levelPlan(comp())).toEqual({ kind: 'fast9', level: 9 });
  });
  it('is fast 8 on level 8', () => {
    expect(levelPlan(comp({ levels: [{ level: 8, boards: 5, avgPlace: 3, share: 0.9 }] }))).toEqual({ kind: 'fast8', level: 8 });
  });
  const threeStar = [{ unit: 'DA_Kobuko19', share: 1, stars: [0, 0.2, 0.8], items: 2, avgPlace: 3, top4: 0.5 }];
  it('is reroll at the carry cost\'s level when the carry is 3-star, whatever the final level', () => {
    expect(levelPlan(comp({ keyUnits: threeStar }), () => 1)).toEqual({ kind: 'reroll', level: 5 });
    expect(levelPlan(comp({ keyUnits: threeStar }), () => 3)).toEqual({ kind: 'reroll', level: 7 });
  });
  it('is not reroll when the 3-star share is under half, the carry costs 4+, or its cost is unknown', () => {
    const low = comp({ levels: [{ level: 7, boards: 5, avgPlace: 3, share: 1 }] });
    expect(levelPlan(low, () => 1)).toEqual({ kind: 'level', level: 7 });
    expect(levelPlan(comp({ keyUnits: threeStar }), () => 4)?.kind).toBe('fast9');
    expect(levelPlan(comp({ keyUnits: threeStar }))?.kind).toBe('fast9');
  });
  it('is null without levels', () => {
    expect(levelPlan(comp({ levels: [] }))).toBeNull();
  });
  it('reads a one-number star array as the 3-star share', () => {
    const only3 = (share: number) => comp({ keyUnits: [{ ...threeStar[0], stars: [share] }] });
    expect(levelPlan(only3(0.987), () => 2)).toEqual({ kind: 'reroll', level: 6 });
    expect(levelPlan(only3(0.4), () => 2)).toEqual({ kind: 'fast9', level: 9 });
  });
  it('gives a comp with only the 3-star share its reroll template', () => {
    const template = (share: number) => templateKind(levelPlan(comp({ keyUnits: [{ ...threeStar[0], stars: [share] }] }), () => 2));
    expect(template(0.987)).toBe('reroll6');
    expect(template(0.4)).toBe('fast9');
  });
});

describe('modalStar', () => {
  it('is the level most boards run the unit at', () => {
    expect(modalStar([0.5, 0.4, 0.1])).toBe(1);
    expect(modalStar([0.1, 0.8, 0.1])).toBe(2);
    expect(modalStar([0, 0.2, 0.8])).toBe(3);
    expect(modalStar([0, 0, 0])).toBe(0);
    expect(modalStar(undefined)).toBe(0);
  });
  it('is 3 when only the 3-star share is known and it is at least half', () => {
    expect(modalStar([0.987])).toBe(3);
    expect(modalStar([0.5])).toBe(3);
  });
  it('is unknown when only the 3-star share is known and it is under half', () => {
    expect(modalStar([0.4])).toBe(0);
  });
});

describe('compName', () => {
  it('joins the main trait and the carry', () => {
    expect(compName(comp(), nameOf)).toBe('Glitter Bomb Kobuko');
  });
  it('falls back to ids for unknown names and skips unique traits', () => {
    const c = comp({ carry: 'DA_Unknown', traits: [{ id: 'DA_X_UniqueTrait', count: 1, breakpoint: 1, step: 1, steps: 1 }, { id: 'DA_Y', count: 2, breakpoint: 2, step: 1, steps: 1 }] });
    expect(compName(c, nameOf)).toBe('DA_Y DA_Unknown');
  });
});

describe('searchComps', () => {
  const a = comp({ id: 'a' });
  const b = comp({
    id: 'b',
    carry: 'DA_Teemo19',
    traits: [{ id: 'DA_Choreographer19', count: 4, breakpoint: 4, step: 3, steps: 4 }],
    keyUnits: [],
    builds: [{ core: ['DA_Teemo19'], flex: [], minorTraits: [], carryItems: ['DA_Rabadon'], boards: 1, avgPlace: 1, ci95: 0, top1: 0, top4: 0, components: { list: [], notCrafted: [] } }],
    augments: [{ id: 'DA_Aug1', boards: 50, avgPlace: 3, byPick: [] }],
  });
  it('matches units, traits, items and augments, any case', () => {
    expect(searchComps([a, b], 'kobuko', nameOf).map((c) => c.id)).toEqual(['a']);
    expect(searchComps([a, b], 'CHOREO', nameOf).map((c) => c.id)).toEqual(['b']);
    expect(searchComps([a, b], 'rabadon', nameOf).map((c) => c.id)).toEqual(['b']);
    expect(searchComps([a, b], 'uplink', nameOf).map((c) => c.id)).toEqual(['b']);
  });
  it('needs every word, and an empty query keeps all', () => {
    expect(searchComps([a, b], 'teemo uplink', nameOf).map((c) => c.id)).toEqual(['b']);
    expect(searchComps([a, b], 'teemo kobuko', nameOf)).toEqual([]);
    expect(searchComps([a, b], '  ', nameOf)).toHaveLength(2);
  });
  it('matches the displayed guide name alongside the build', () => {
    expect(searchComps([a, b], 'rainbow teemo', nameOf, (id) => id === 'b' ? 'Rainbow' : '')).toEqual([b]);
  });
});

describe('sortComps', () => {
  const x = comp({ id: 'x', avgPlace: 3, top4: 0.4, top1: 0.2, playRate: 0.01, boards: 500 });
  const y = comp({ id: 'y', avgPlace: 2, top4: 0.6, top1: 0.1, playRate: 0.05, boards: 100 });
  const z = comp({ id: 'z', avgPlace: 1, top4: 0.9, top1: 0.9, playRate: 0.9, boards: 99999, ranked: false });
  it('sorts by each number, small samples last', () => {
    expect(sortComps([x, y, z], 'place').map((c) => c.id)).toEqual(['y', 'x', 'z']);
    expect(sortComps([x, y, z], 'top4').map((c) => c.id)).toEqual(['y', 'x', 'z']);
    expect(sortComps([x, y, z], 'top1').map((c) => c.id)).toEqual(['x', 'y', 'z']);
    expect(sortComps([x, y, z], 'playRate').map((c) => c.id)).toEqual(['y', 'x', 'z']);
    expect(sortComps([x, y, z], 'boards').map((c) => c.id)).toEqual(['x', 'y', 'z']);
  });
  it('does not change its input', () => {
    const list = [x, y];
    sortComps(list, 'place');
    expect(list.map((c) => c.id)).toEqual(['x', 'y']);
  });
});

describe('isStale', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  it('is stale when the backend says so', () => {
    expect(isStale('2026-12-13T11:00:00Z', true, now)).toBe(true);
  });
  it('is stale past 36 hours, fresh before', () => {
    expect(isStale(new Date(now - STALE_MS - 1000).toISOString(), false, now)).toBe(true);
    expect(isStale(new Date(now - STALE_MS + 1000).toISOString(), false, now)).toBe(false);
  });
  it('is stale without a readable date', () => {
    expect(isStale(undefined, false, now)).toBe(true);
    expect(isStale('nonsense', false, now)).toBe(true);
  });
});

describe('small helpers', () => {
  it('orders patches newest first', () => {
    expect(['16.9', '16.24', '15.20'].sort(comparePatch)).toEqual(['16.24', '16.9', '15.20']);
  });
  it('scales heat to the biggest share', () => {
    expect(heat(0.25, 0.5)).toBe(0.5);
    expect(heat(1, 0)).toBe(0);
  });
});
