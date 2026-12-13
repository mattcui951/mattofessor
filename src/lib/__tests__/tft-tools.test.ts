import { describe, expect, it } from 'vitest';
import type { TftComp, TftSet } from '../tft';
import {
  addItem, boardFromComp, cleanList, countTraits, decodeBoard, decodeList, emblemTrait, emptyBoard, encodeBoard, encodeList, knownOf, migrateBoards, migrateLists, moveComp, moveUnit, newList,
  parseCompId, placeUnit, recipeGrid, removeAt, toggleAugment, type Board,
} from '../tft-tools';

const set = {
  units: [
    { unit: 'DA_A19', cost: 1, traits: ['DA_Arc19', 'DA_Fro19'] },
    { unit: 'DA_B19', cost: 2, traits: ['DA_Arc19'] },
    { unit: 'DA_C19', cost: 3, traits: ['DA_Fro19', 'DA_Solo_UniqueTrait'] },
  ],
  traits: [
    { trait: 'DA_Arc19', breakpoints: [{ count: 2, style: 'bronze' }, { count: 4, style: 'gold' }] },
    { trait: 'DA_Fro19', breakpoints: [{ count: 2, style: 'bronze' }, { count: 4, style: 'silver' }] },
    { trait: 'DA_Illbeats19', breakpoints: [{ count: 2, style: 'bronze' }] },
    { trait: 'DA_Solo_UniqueTrait', breakpoints: [{ count: 1, style: 'unique' }] },
  ],
  items: [
    { item: 'DA_Sword', kind: 'item', recipe: ['DA_Component_Bow', 'DA_Component_Rod'] },
    { item: 'DA_Arc19_Emblem', kind: 'emblem', recipe: ['DA_Component_Bow', 'DA_Component_Bow'] },
    { item: 'DA_IllBeats19_Emblem', kind: 'emblem', recipe: ['DA_Component_Rod', 'DA_Component_Rod'] },
    { item: 'DA_Component_Bow', kind: 'component' },
    { item: 'DA_Component_Rod', kind: 'component' },
  ],
  augments: [{ augment: 'DA_Aug1', tier: 'gold' }, { augment: 'DA_Aug2', tier: null }],
} as unknown as TftSet;

const board = (units: [string, number, number, number?, string[]?][], augments: string[] = []): Board => ({
  set: 19,
  augments,
  units: units.map(([unit, row, col, star, items]) => ({ unit, row, col, star: (star ?? 1) as 1 | 2 | 3, items: items ?? [] })),
});

describe('board edits', () => {
  it('places on the first free hex, back row first, and refuses a taken hex', () => {
    let b = placeUnit(emptyBoard(19), 'DA_A19')!;
    expect(b.units[0]).toMatchObject({ row: 4, col: 1 });
    expect(placeUnit(b, 'DA_B19', { row: 4, col: 1 })).toBeNull();
    b = placeUnit(b, 'DA_B19', { row: 1, col: 3 })!;
    expect(b.units).toHaveLength(2);
  });
  it('moves to an empty hex and swaps with a unit there', () => {
    let b = board([['DA_A19', 1, 1], ['DA_B19', 2, 2]]);
    b = moveUnit(b, { row: 1, col: 1 }, { row: 3, col: 3 });
    expect(b.units.find((u) => u.unit === 'DA_A19')).toMatchObject({ row: 3, col: 3 });
    b = moveUnit(b, { row: 3, col: 3 }, { row: 2, col: 2 });
    expect(b.units.find((u) => u.unit === 'DA_A19')).toMatchObject({ row: 2, col: 2 });
    expect(b.units.find((u) => u.unit === 'DA_B19')).toMatchObject({ row: 3, col: 3 });
    expect(moveUnit(b, { row: 1, col: 1 }, { row: 9, col: 9 })).toBe(b);
  });
  it('limits items to 3 and augments to 3', () => {
    let b: Board | null = board([['DA_A19', 1, 1]]);
    for (const i of ['x', 'y', 'z']) b = addItem(b!, 1, 1, i);
    expect(addItem(b!, 1, 1, 'w')).toBeNull();
    let g: Board | null = emptyBoard(19);
    for (const a of ['a', 'b', 'c']) g = toggleAugment(g!, a);
    expect(toggleAugment(g!, 'd')).toBeNull();
    expect(toggleAugment(g!, 'b')!.augments).toEqual(['a', 'c']);
    expect(removeAt(board([['DA_A19', 1, 1]]), 1, 1).units).toHaveLength(0);
  });
});

describe('trait counting', () => {
  it('counts each distinct unit once', () => {
    const rows = countTraits(board([['DA_A19', 1, 1], ['DA_A19', 1, 2], ['DA_B19', 1, 3]]).units, set);
    const arc = rows.find((r) => r.id === 'DA_Arc19')!;
    expect(arc.count).toBe(2);
    expect(arc).toMatchObject({ breakpoint: 2, next: 4, step: 1, steps: 2, active: true });
  });
  it('adds an emblem trait to its holder, once', () => {
    const rows = countTraits(board([['DA_A19', 1, 1], ['DA_C19', 1, 2, 1, ['DA_Arc19_Emblem']]]).units, set);
    expect(rows.find((r) => r.id === 'DA_Arc19')!.count).toBe(2);
    // The holder already has Frontman: an Arc emblem on A19 gives nothing twice.
    const again = countTraits(board([['DA_A19', 1, 1, 1, ['DA_Arc19_Emblem']]]).units, set);
    expect(again.find((r) => r.id === 'DA_Arc19')!.count).toBe(1);
  });
  it('matches an emblem to its trait ignoring case, lists unreached traits last', () => {
    expect(emblemTrait('DA_IllBeats19_Emblem', set)).toBe('DA_Illbeats19');
    expect(emblemTrait('DA_Sword', set)).toBeNull();
    const rows = countTraits(board([['DA_A19', 1, 1], ['DA_B19', 1, 2], ['DA_C19', 1, 3]]).units, set);
    expect(rows.map((r) => r.id)).toEqual(['DA_Arc19', 'DA_Fro19', 'DA_Solo_UniqueTrait']);
    const lone = countTraits(board([['DA_B19', 1, 1]]).units, set);
    expect(lone[0]).toMatchObject({ active: false, breakpoint: 0, next: 2, step: 0 });
  });
  it('a copy elsewhere does not double an emblem holder', () => {
    const rows = countTraits(board([['DA_B19', 1, 1, 1, ['DA_IllBeats19_Emblem']], ['DA_B19', 1, 2, 1, ['DA_IllBeats19_Emblem']]]).units, set);
    expect(rows.find((r) => r.id === 'DA_Illbeats19')!.count).toBe(1);
  });
});

describe('board share code', () => {
  const b = board([['DA_A19', 4, 1, 3, ['DA_Sword', 'DA_Arc19_Emblem']], ['DA_B19', 1, 7, 2]], ['DA_Aug1']);
  const known = knownOf(set);
  it('round trips', () => {
    const code = encodeBoard(b);
    expect(code.startsWith('TB1.')).toBe(true);
    expect(code).not.toMatch(/[^A-Za-z0-9_.-]/);
    const r = decodeBoard(code, known, 19);
    expect(r).toEqual({ ok: true, board: b, dropped: [], otherSet: false });
  });
  it('reads a pasted link and whitespace', () => {
    const r = decodeBoard(`  https://x/#/tft/builder/${encodeBoard(b)}\n`, known, 19);
    expect(r.ok && r.board.units).toHaveLength(2);
  });
  it('drops unknown ids and says so, and notes another set', () => {
    const code = encodeBoard(board([['DA_A19', 1, 1, 1, ['DA_Gone']], ['DA_Ghost19', 2, 2]], ['DA_Nope']));
    const r = decodeBoard(code, known, 20);
    expect(r).toMatchObject({ ok: true, otherSet: true });
    if (r.ok) {
      expect(r.board.units.map((u) => u.unit)).toEqual(['DA_A19']);
      expect(r.dropped.sort()).toEqual(['Gone', 'Ghost19', 'Nope'].sort());
    }
  });
  it('rejects bad input without throwing', () => {
    for (const bad of ['', '   ', 'hello', 'TB1.', 'TB1.!!!', 'TB1.bm90anNvbg', 'TB2.' + encodeBoard(b).slice(4), 'XX1.abc']) {
      const r = decodeBoard(bad, known, 19);
      expect(r.ok).toBe(false);
    }
    const wrong = 'TB1.' + btoa(JSON.stringify({ a: 1 }));
    expect(decodeBoard(wrong, known, 19).ok).toBe(false);
  });
  it('ignores hexes off the board, repeated hexes and bad stars', () => {
    const body = [19, [['A19', 9, 1, 1, []], ['A19', 1, 1, 7, []], ['B19', 1, 1, 1, []]], []];
    const code = 'TB1.' + btoa(JSON.stringify(body)).replace(/=+$/, '');
    const r = decodeBoard(code, known, 19);
    expect(r.ok && r.board.units).toEqual([{ unit: 'DA_A19', row: 1, col: 1, star: 1, items: [] }]);
    expect(r.ok && r.dropped).toEqual(['A19', 'B19']);
  });
});

describe('board from a comp', () => {
  const comp = {
    carry: 'DA_A19',
    levels: [{ level: 7, boards: 10, avgPlace: 3, share: 0.2 }, { level: 8, boards: 30, avgPlace: 3, share: 0.6 }],
    byLevel: [
      { level: 7, avgPlace: 3, boards: [{ units: ['DA_A19'], traits: [], boards: 1, avgPlace: 3, top1: 0, top4: 0 }] },
      { level: 8, avgPlace: 3, boards: [{ units: ['DA_A19', 'DA_B19', 'DA_C19'], traits: [], boards: 1, avgPlace: 3, top1: 0, top4: 0 }] },
    ],
    keyUnits: [{ unit: 'DA_A19', share: 1, stars: [0, 0.2, 0.8], items: 3, avgPlace: 3, top4: 0.5 }],
    builds: [{ core: [], flex: [], carryItems: ['DA_Sword', 'DA_Sword', 'DA_Sword', 'DA_Sword'], assist: { unit: 'DA_B19', items: ['DA_Arc19_Emblem'] } }],
    unitItems: [{ unit: 'DA_C19', items: [{ id: 'i1', boards: 1, avgPlace: 3 }, { id: 'i2', boards: 9, avgPlace: 3 }] }],
    positions: {
      rateKind: 'top4',
      units: [{ unit: 'DA_A19', hexes: [{ row: 4, col: 4, share: 0.5, rate: 0.5 }] }, { unit: 'DA_B19', hexes: [{ row: 4, col: 4, share: 0.4, rate: 0.5 }, { row: 3, col: 2, share: 0.3, rate: 0.5 }] }],
    },
  } as unknown as TftComp;
  it('uses the most common level board, measured hexes, stars and items', () => {
    const b = boardFromComp(comp, 19);
    expect(b.set).toBe(19);
    expect(b.units.map((u) => u.unit)).toEqual(['DA_A19', 'DA_B19', 'DA_C19']);
    const [a, bb, c] = b.units;
    expect(a).toMatchObject({ row: 4, col: 4, star: 3 });
    expect(a.items).toEqual(['DA_Sword']);
    // B's top hex is taken by A, so its next one.
    expect(bb).toMatchObject({ row: 3, col: 2, items: ['DA_Arc19_Emblem'] });
    // C has no position: first free hex, back row first.
    expect(c).toMatchObject({ row: 4, col: 1, items: ['i2', 'i1'] });
  });
});

describe('recipe grid', () => {
  it('fills both halves and leaves the rest empty', () => {
    const g = recipeGrid(set);
    expect(g.components).toEqual(['DA_Component_Bow', 'DA_Component_Rod']);
    expect(g.cells[0][1]?.item).toBe('DA_Sword');
    expect(g.cells[1][0]?.item).toBe('DA_Sword');
    expect(g.cells[0][0]?.item).toBe('DA_Arc19_Emblem');
    expect(g.cells[1][1]?.item).toBe('DA_IllBeats19_Emblem');
  });
});

describe('comp lists', () => {
  it('moves a comp between tiers and out', () => {
    let l = newList('Mine');
    expect(l.tiers.map((t) => t.name)).toEqual(['S', 'A', 'B', 'C', 'D']);
    l = moveComp(l, 'c1', l.tiers[0].id);
    l = moveComp(l, 'c2', l.tiers[0].id, 0);
    expect(l.tiers[0].comps).toEqual(['c2', 'c1']);
    l = moveComp(l, 'c1', l.tiers[2].id);
    expect(l.tiers[0].comps).toEqual(['c2']);
    expect(l.tiers[2].comps).toEqual(['c1']);
    l = { ...l, notes: { c1: 'x' } };
    l = moveComp(l, 'c1', null);
    expect(l.notes).toEqual({});
    expect(l.tiers.flatMap((t) => t.comps)).toEqual(['c2']);
  });
  it('round trips a share code and rejects bad ones', () => {
    let l = newList('Patch 19 picks');
    l = moveComp(l, 'DA_X19~DA_Y19.4', l.tiers[1].id);
    l = { ...l, notes: { 'DA_X19~DA_Y19.4': 'roll at 5' } };
    const code = encodeList(l);
    expect(code.startsWith('TL1.')).toBe(true);
    const r = decodeList(code);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.list.name).toBe('Patch 19 picks');
      expect(r.list.tiers.map((t) => t.comps)).toEqual([[], ['DA_X19~DA_Y19.4'], [], [], []]);
      expect(r.list.notes).toEqual({ 'DA_X19~DA_Y19.4': 'roll at 5' });
    }
    for (const bad of ['', 'nope', 'TL1.', 'TL1.%%%', 'TL9.' + code.slice(4), 'TB1.' + code.slice(4)]) expect(decodeList(bad).ok).toBe(false);
  });
  it('cleans a damaged list: duplicate comps, bad notes, no tiers', () => {
    const l = cleanList({ id: 'a', name: 'n', tiers: [{ id: 't1', name: 'S', comps: ['c', 'c', 5] }, { id: 't2', name: 'A', comps: ['c', 'd'] }], notes: { c: 'ok', zzz: 'orphan', d: 7 } })!;
    expect(l.tiers.map((t) => t.comps)).toEqual([['c'], ['d']]);
    expect(l.notes).toEqual({ c: 'ok' });
    expect(cleanList({ name: 'x', tiers: [] })).toBeNull();
    expect(cleanList('x')).toBeNull();
  });
  it('migrates storage: current, an older bare array, garbage', () => {
    const one = newList('A');
    expect(migrateLists({ v: 1, lists: [one] })).toHaveLength(1);
    expect(migrateLists([one, one])).toHaveLength(1);
    expect(migrateLists(null)).toEqual([]);
    expect(migrateLists('x')).toEqual([]);
    expect(migrateLists({ v: 9, lists: [{ nonsense: true }, one] })).toHaveLength(1);
  });
  it('migrates saved boards and repairs their units', () => {
    const raw = { v: 1, boards: [{ id: 'b1', name: 'Mine', board: { set: 19, units: [{ unit: 'DA_A19', row: 1, col: 1, star: 9, items: ['a', 2, 'b', 'c', 'd'] }, { unit: 'DA_A19', row: 1, col: 1 }, { unit: 5 }], augments: ['x'] } }, { nonsense: 1 }] };
    const out = migrateBoards(raw);
    expect(out).toHaveLength(1);
    expect(out[0].board.units).toEqual([{ unit: 'DA_A19', row: 1, col: 1, star: 1, items: ['a', 'b', 'c'] }]);
    expect(migrateBoards(undefined)).toEqual([]);
  });
  it('reads the carry and trait out of a comp id', () => {
    expect(parseCompId('DA_Kobuko19~DA_GlitterBomb19.5+DA_Choreographer19.4')).toEqual({ carry: 'DA_Kobuko19', trait: 'DA_GlitterBomb19' });
    expect(parseCompId('DA_Solo19')).toEqual({ carry: 'DA_Solo19', trait: '' });
  });
});
