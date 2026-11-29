import { describe, expect, it } from 'vitest';
import { hasStat, isBootsItem, rank, terms } from '../itemFilter';

const names: Record<string, string> = { mr: '魔抗', ad: '攻击力', as: '攻击速度' };
const statName = (k: string) => names[k] ?? k;
const item = (id: number, name: string, tags: string[], colloq = '', boots = false) => ({ id, name, tags, colloq, boots });

const berserker = item(3006, '狂战士胫甲', ['Boots', 'AttackSpeed'], '攻速鞋;gongsuxie;kzs', true);
const basic = item(1001, '鞋子', ['Boots'], ';Boots');
const mercurial = item(3111, '水银之靴', ['Boots', 'SpellBlock', 'Tenacity'], ';shuiyinzhixue;syzx', true);
const force = item(2501, '自然之力', ['SpellBlock', 'Health']);

describe('item search', () => {
  it('finds every boots by the word for boots, the name first', () => {
    const found = [berserker, basic, mercurial, force].map((x) => rank(x, terms('鞋'), statName, '鞋子'));
    expect(found).toEqual([2, 0, 3, null]);
    expect(isBootsItem(basic)).toBe(true);
  });

  it('knows nicknames, pinyin and stat names', () => {
    expect(rank(berserker, terms('攻速鞋'), statName, '鞋子')).toBe(2);
    expect(rank(mercurial, terms('SYZX'), statName, '鞋子')).toBe(2);
    expect(rank(force, terms('魔抗'), statName, '鞋子')).toBe(3);
    expect(rank(mercurial, terms('魔抗 鞋'), statName, '鞋子')).toBe(3);
    expect(rank(force, terms('魔抗 鞋'), statName, '鞋子')).toBeNull();
  });

  it('matches a stat filter by its tags', () => {
    expect(hasStat(force, 'mr')).toBe(true);
    expect(hasStat(force, 'health')).toBe(true);
    expect(hasStat(force, 'ad')).toBe(false);
  });
});
