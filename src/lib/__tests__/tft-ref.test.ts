import { describe, expect, it } from 'vitest';
import { activeBreakpoint, fmtStat, hasRef, isUntranslated, itemStatPieces, refFile, refLang, refSearchText, textMatches, unitStatRows, type TftRef } from '../tft-ref';
import type { TftIndex } from '../tft';

const index = (ref: unknown, flags?: Record<string, boolean>) => ({ schema: 1, current: '16.24', updatedAt: '', flags, patches: [{ patch: '16.24', set: 19, ddVersion: '16.24.1', sources: {}, ref }] }) as unknown as TftIndex;

describe('refFile', () => {
  const ref = { en: { file: '16.24/ref/en.json', missing: 0 }, zh_tw: { file: '16.24/ref/zh_tw.json', missing: 2 } };
  it('maps app locales to file names', () => {
    expect(refLang('zh-TW')).toBe('zh_tw');
    expect(refLang('ko')).toBe('ko');
  });
  it('reads the language file, else English', () => {
    expect(refFile(index(ref), '16.24', 'zh_tw')).toEqual({ path: '16.24/ref/zh_tw.json', lang: 'zh_tw', missing: 2 });
    expect(refFile(index(ref), '16.24', 'fr')).toEqual({ path: '16.24/ref/en.json', lang: 'en', missing: 0 });
  });
  it('is nothing without files, without the patch, or with the kill switch', () => {
    expect(refFile(index(undefined), '16.24', 'en')).toBeUndefined();
    expect(refFile(index(ref), '16.99', 'en')).toBeUndefined();
    expect(refFile(index(ref, { ref: false }), '16.24', 'en')).toBeUndefined();
    expect(refFile(index(ref, { augments: false }), '16.24', 'en')).toBeDefined();
    expect(refFile(null, '16.24', 'en')).toBeUndefined();
  });
});

describe('activeBreakpoint', () => {
  const bps = [{ count: 2 }, { count: 4 }, { count: 6 }];
  it('is the highest step reached', () => {
    expect(activeBreakpoint(bps, 1)).toBeNull();
    expect(activeBreakpoint(bps, 2)).toEqual({ count: 2 });
    expect(activeBreakpoint(bps, 5)).toEqual({ count: 4 });
    expect(activeBreakpoint(bps, 9)).toEqual({ count: 6 });
    expect(activeBreakpoint(bps, undefined)).toBeNull();
    expect(activeBreakpoint(undefined, 3)).toBeNull();
  });
});

describe('stat formatting', () => {
  it('shows per-star arrays and plain numbers', () => {
    expect(fmtStat([1100, 1980, 3564])).toBe('1100 / 1980 / 3564');
    expect(fmtStat(0.6)).toBe('0.6');
    expect(fmtStat(0.66666)).toBe('0.67');
    expect(fmtStat(undefined)).toBe('');
  });
  it('lists a unit stat table in order', () => {
    const rows = unitStatRows({ hp: [1100, 1980, 3564], ad: [85, 128, 191], armor: 60, mr: 60, as: 0.6, range: 2, mana: [0, 30], crit: 25, critDamage: 140 });
    expect(rows.map((r) => r.key)).toEqual(['hp', 'ad', 'armor', 'mr', 'as', 'range', 'mana', 'crit', 'critDamage']);
    expect(rows[0]).toEqual({ key: 'hp', value: '1100 / 1980 / 3564', stars: true });
    expect(rows.find((r) => r.key === 'mana')?.value).toBe('0 / 30');
    expect(rows.find((r) => r.key === 'crit')?.value).toBe('25%');
    expect(unitStatRows(undefined)).toEqual([]);
  });
  it('writes item stats with signs and percents', () => {
    expect(itemStatPieces({ as: 10, ap: 10, hp: 150, zero: 0, dr: 5 })).toEqual([
      { key: 'ap', value: '+10%' },
      { key: 'as', value: '+10%' },
      { key: 'dr', value: '+5%' },
      { key: 'hp', value: '+150' },
    ]);
    expect(itemStatPieces(undefined)).toEqual([]);
  });
});

describe('isUntranslated', () => {
  it('flags Chinese in other languages', () => {
    expect(isUntranslated('获得25%攻击速度', 'en')).toBe(true);
    expect(isUntranslated('Gain 25% Attack Speed', 'en')).toBe(false);
    expect(isUntranslated('공격 속도 25% 획득 获得', 'ko')).toBe(true);
    expect(isUntranslated('공격 속도 25% 획득', 'ko')).toBe(false);
    expect(isUntranslated('攻撃速度を25%得る', 'ja')).toBe(false);
    expect(isUntranslated('获得25%攻击速度', 'ja')).toBe(true);
    expect(isUntranslated('获得25%攻击速度', 'zh')).toBe(false);
    expect(isUntranslated('獲得25%攻擊速度', 'zh_tw')).toBe(false);
    expect(isUntranslated('', 'en')).toBe(false);
  });
});

describe('lookups and search', () => {
  const ref = { units: { A: { name: 'A', cost: 1, traits: [], ability: { name: 'Zap', text: 'Hits for 50' }, role: 'Mage' } }, traits: { T: { name: 'T', text: 'desc', breakpoints: [{ count: 2, text: 'bp two' }] } }, items: {}, augments: { G: { name: 'G' } } } as unknown as TftRef;
  it('knows what it has', () => {
    expect(hasRef(ref, 'unit', 'A')).toBe(true);
    expect(hasRef(ref, 'item', 'A')).toBe(false);
    expect(hasRef(null, 'unit', 'A')).toBe(false);
  });
  it('searches the texts', () => {
    expect(refSearchText('unit', ref.units.A)).toEqual(['Mage', 'Zap', 'Hits for 50']);
    expect(refSearchText('trait', ref.traits.T)).toEqual(['desc', 'bp two']);
    expect(textMatches(['hits', '50'], ...refSearchText('unit', ref.units.A))).toBe(true);
    expect(textMatches(['nope'], 'hits')).toBe(false);
    expect(textMatches([], 'x')).toBe(true);
    expect(textMatches(['ap'], '12% %i:scaleAP%')).toBe(false);
  });
});
