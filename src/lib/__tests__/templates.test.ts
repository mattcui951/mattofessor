import { describe, expect, it } from 'vitest';
import { followSet, linkedChampions, preview, sameSet } from '../templates';
import type { BuildSet, Content } from '../types';

const set = (items: number[][], extra: Partial<BuildSet> = {}): BuildSet => ({ name: '@tank', starters: [], boots: [3047], items, situational: [], note: '', ...extra });

describe('build templates', () => {
  it('compares sets without empty steps or the link', () => {
    expect(sameSet(set([[3143], []], { template: 't1' }), set([[3143]]))).toBe(true);
    expect(sameSet(set([[3143]]), set([[3143, 3075]]))).toBe(false);
    expect(sameSet(set([[3143]]), set([[3143]], { note: 'x' }))).toBe(false);
  });

  it('finds the champions following a template', () => {
    const c = {
      builds: { 1: { sets: [set([[1]], { template: 't1' })] }, 2: { sets: [set([[1]])] }, 3: { sets: [set([[1]], { template: 't2' })] } },
    } as unknown as Content;
    expect(linkedChampions(c, 't1')).toEqual([1]);
  });

  it('follows a copy of the template, shown by boots and first choices', () => {
    const tp = { id: 't1', title: '坦克通用', set: set([[3143, 3075], [], [3065]]) };
    const s = followSet(tp);
    expect(s.template).toBe('t1');
    s.items[0].push(1);
    expect(tp.set.items[0]).toEqual([3143, 3075]);
    expect(preview(tp.set)).toEqual([3047, 3143, 3065]);
  });
});
