import { describe, expect, it } from 'vitest';
import type { TftComp } from '../tft';
import { isPin, PIN_BYTES_MAX, PIN_BYTES_TARGET, pinBytes, pinFromComp, type PinInput } from '../tft-pin';
import type { TftGuide } from '../types';

const NAMES: Record<string, string> = { U_Carry: 'Kobuko', T_Main: 'Glitter Bomb' };
const nameOf = (_k: string, id: string) => NAMES[id] ?? '';

function comp(over: Partial<TftComp> = {}): TftComp {
  return {
    id: 'U_Carry~T_Main.5',
    tier: 'all',
    carry: 'U_Carry',
    traits: [{ id: 'T_Main', count: 5, breakpoint: 5, step: 2, steps: 4 }],
    boards: 900,
    playRate: 0.02,
    avgPlace: 4,
    ci95: 0.1,
    top1: 0.1,
    top4: 0.5,
    levels: [{ level: 8, boards: 600, avgPlace: 4, share: 0.7 }],
    keyUnits: [
      { unit: 'U_Carry', share: 1, stars: [0, 0.8, 0.2], items: 3, avgPlace: 4, top4: 0.5 },
      { unit: 'U_Tank', share: 0.9, stars: [0.1, 0.9, 0], items: 2, avgPlace: 4, top4: 0.5 },
    ],
    builds: [
      {
        core: ['U_Carry', 'U_Tank', 'U_Assist'],
        flex: ['U_Flex'],
        minorTraits: [],
        carryItems: ['I_A', 'I_B', 'I_C', 'I_D'],
        assist: { unit: 'U_Assist', items: ['I_E'] },
        boards: 500,
        avgPlace: 4,
        ci95: 0.1,
        top1: 0.1,
        top4: 0.5,
        components: { list: [{ id: 'C_1', count: 2, core: true }, { id: 'C_2', count: 1, core: false }], notCrafted: [] },
      },
    ],
    hiddenBuilds: 0,
    augments: [{ id: 'AUG_secret', boards: 10, avgPlace: 3, byPick: [] }],
    unitItems: [{ unit: 'U_Tank', items: [{ id: 'I_T1', boards: 1, avgPlace: 4 }, { id: 'I_T2', boards: 1, avgPlace: 4 }, { id: 'I_T3', boards: 1, avgPlace: 4 }, { id: 'I_T4', boards: 1, avgPlace: 4 }] }],
    itemHolders: [],
    byLevel: [],
    unknownRows: [],
    ranked: true,
    transitions: [{ level: 5, boards: [{ units: ['U_Carry', 'U_Tank'], added: [], dropped: [], share: 0.5, rate: 0.5, n: 10 }] }],
    positions: {
      rateKind: 'top4',
      units: [],
      boards: [
        { hexes: [{ unit: 'U_Tank', row: 1, col: 2 }], share: 0.1, rate: 0.5 },
        { hexes: [{ unit: 'U_Carry', row: 4, col: 3 }, { unit: 'U_Tank', row: 1, col: 3 }], share: 0.3, rate: 0.5 },
      ],
    },
    ...over,
  } as TftComp;
}

const guide = (over: Partial<TftGuide> = {}): TftGuide => ({
  patch: '16.24',
  updated: '',
  difficulty: 'medium',
  plan: [
    { stage: '4-1', action: 'level', level: 8, note: { en: 'Fast 8', ja: '8へ' } },
    { stage: '2-1', action: 'hold', level: 5, note: { en: 'Hold' } },
  ],
  early: [{ stage: '2-5', units: ['U_Tank'], items: { U_Tank: ['I_X'] } }],
  tips: { en: ['one', 'two'], ja: ['い', 'ろ', 'は', 'に', 'ほ', 'へ', 'と'] },
  name: { en: 'Sona Rainbow' },
  ...over,
});

const input = (over: Partial<PinInput> = {}): PinInput => ({
  comp: comp(),
  patch: '16.24',
  region: 'cn',
  tier: 'all',
  ddVersion: '16.24.1',
  lang: 'en',
  nameOf,
  costOf: (u) => (u === 'U_Carry' ? 4 : 2),
  text: (k) => `T:${k}`,
  set: { items: [{ item: 'I_A', kind: 'item', recipe: ['C_1', 'C_2'] }, { item: 'I_B', kind: 'item' }] },
  now: new Date('2026-12-13T10:00:00Z'),
  ...over,
});

describe('pinFromComp', () => {
  it('freezes the comp with what the card needs', () => {
    const p = pinFromComp(input());
    expect(p).toMatchObject({ v: 1, pinnedAt: '2026-12-13T10:00:00.000Z', patch: '16.24', region: 'cn', tier: 'all', ddVersion: '16.24.1', compId: 'U_Carry~T_Main.5', carry: 'U_Carry', name: 'Glitter Bomb Kobuko' });
    expect(p.traits).toEqual([{ id: 'T_Main', count: 5, breakpoint: 5, step: 2, steps: 4 }]);
    expect(isPin(p)).toBe(true);
    expect(isPin({ v: 2 })).toBe(false);
    expect(isPin(null)).toBe(false);
  });

  it('builds the board from the top build: core then flex, stars and items', () => {
    const { board } = pinFromComp(input());
    expect(board.map((u) => [u.unit, u.core])).toEqual([['U_Carry', true], ['U_Tank', true], ['U_Assist', true], ['U_Flex', false]]);
    const carry = board[0];
    expect(carry).toMatchObject({ carry: true, assist: false, stars: 2, items: ['I_A', 'I_B', 'I_C'] });
    expect(board[2]).toMatchObject({ assist: true, carry: false, items: ['I_E'], stars: 0 });
    // Other units take their most used items, up to three.
    expect(board[1].items).toEqual(['I_T1', 'I_T2', 'I_T3']);
    expect(board[3].items).toEqual([]);
  });

  it('keeps the component list and a recipe for each carried item', () => {
    const { components } = pinFromComp(input());
    expect(components.list).toEqual([{ id: 'C_1', count: 2, core: true }, { id: 'C_2', count: 1, core: false }]);
    expect(components.recipes.find((r) => r.item === 'I_A')?.parts).toEqual(['C_1', 'C_2']);
    expect(components.recipes.find((r) => r.item === 'I_B')?.parts).toBeNull();
    expect(components.recipes.map((r) => r.item)).toContain('I_E');
    expect(pinFromComp(input({ set: null })).components.recipes.every((r) => r.parts === null)).toBe(true);
  });

  it("uses the guide's plan in the user's language, in time order", () => {
    const p = pinFromComp(input({ guide: guide(), lang: 'ja' }));
    expect(p.plan).toBe('guide');
    expect(p.levels).toEqual([
      { stage: '2-1', action: 'hold', level: null, note: 'Hold' },
      { stage: '4-1', action: 'level', level: 8, note: '8へ' },
    ]);
    expect(p.name).toBe('Sona Rainbow');
    expect(p.early).toEqual([{ stage: '2-5', units: ['U_Tank'], items: { U_Tank: ['I_X'] } }]);
  });

  it('picks the guide text by language, falling back to English', () => {
    const p = pinFromComp(input({ guide: guide(), lang: 'fr' }));
    expect(p.levels[1].note).toBe('Fast 8');
    expect(p.tips).toEqual(['one', 'two']);
    expect(pinFromComp(input({ guide: guide(), lang: 'ja' })).tips).toHaveLength(5);
  });

  it('falls back to the standard plan and measured early boards without a guide', () => {
    const p = pinFromComp(input());
    // A 4-cost carry that most boards end at level 8 with: fast 8.
    expect(p.plan).toBe('standard');
    expect(p.levels.length).toBeGreaterThan(3);
    expect(p.levels.some((s) => s.note.startsWith('T:tft.g.gn.'))).toBe(true);
    expect(p.levels.every((s) => (s.action === 'level') === (s.level !== null))).toBe(true);
    expect(p.early).toEqual([{ stage: LEVEL5, units: ['U_Carry', 'U_Tank'], items: { U_Carry: ['I_A', 'I_B', 'I_C'] } }]);
    expect(p.tips).toEqual([]);
    expect(p.name).toBe('Glitter Bomb Kobuko');
    expect(pinFromComp(input({ comp: comp({ levels: [] }) })).plan).toBe('none');
  });

  it('keeps the most common positioning board, none without positions', () => {
    expect(pinFromComp(input()).position).toEqual([{ unit: 'U_Carry', row: 4, col: 3 }, { unit: 'U_Tank', row: 1, col: 3 }]);
    expect(pinFromComp(input({ comp: comp({ positions: undefined }) })).position).toBeNull();
  });

  it('never holds augments and stays small', () => {
    const p = pinFromComp(input({ guide: guide({ tips: { en: Array(10).fill('x'.repeat(300)) }, plan: Array.from({ length: 30 }, (_, i) => ({ stage: '3-1', action: 'roll' as const, level: null, note: { en: 'n'.repeat(400) + i } })) }) }));
    const text = JSON.stringify(p);
    expect(text).not.toMatch(/augment/i);
    expect(text).not.toContain('AUG_secret');
    expect(Object.keys(p)).not.toContain('augments');
    expect(pinBytes(p)).toBeLessThan(PIN_BYTES_TARGET);
    expect(pinBytes(p)).toBeLessThan(PIN_BYTES_MAX);
    expect(p.levels.length).toBeLessThanOrEqual(20);
    expect(p.tips).toHaveLength(5);
  });
});

const LEVEL5 = '2-5';
