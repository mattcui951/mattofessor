import { describe, expect, it } from 'vitest';
import { coreLine, emptySet, setName, setsOf, STEPS } from '../buildSets';

const t = (key: string) => ({ 'buildStyle.crit': '暴击装' })[key] ?? key;

describe('build sets', () => {
  it('names a style in the app language, else the written name', () => {
    expect(setName('@crit', t, '未命名')).toBe('暴击装');
    expect(setName('暴力AP', t, '未命名')).toBe('暴力AP');
    expect(setName('  ', t, '未命名')).toBe('未命名');
    expect(setName('@nope', t, '未命名')).toBe('@nope');
  });

  it('reads a build written before sets as one set, boots split out', () => {
    const old = { starters: [1055], order: [3006, 3031, 6672], situational: [3026], note: 'n', updated: '' };
    expect(setsOf(old, (id) => id === 3006)).toEqual([
      { name: '', starters: [1055], boots: [3006], items: [[3031], [6672]], situational: [3026], note: 'n' },
    ]);
    const sets = [{ ...emptySet('@tank'), items: [[3143]] }];
    expect(setsOf({ ...old, sets }, () => false)).toBe(sets);
  });

  it('starts a new set with empty item steps', () => {
    expect(emptySet().items).toHaveLength(STEPS);
  });

  it('writes the core line with each step\'s choices', () => {
    const name = (id: number) => ({ 1: 'A', 2: 'B', 3: 'C' })[id] ?? '';
    expect(coreLine({ ...emptySet(), items: [[1, 2], [], [3]] }, name)).toBe('A / B › C');
  });
});
