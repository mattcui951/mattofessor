/**
 * The TFT reference file (`<patch>/ref/<lang>.json`, format in `docs/tft-ref-format.md`): what every
 * unit, trait, item and augment does, with numbers, in one language. Pure lookups and formatting
 * for the hover cards and detail pages; loading lives in `tft.svelte.ts`.
 */
import type { TftIndex } from './tft';

export const REF_SCHEMA = 1;

/** A number, or one value per star (1, 2, 3). */
export type RefNum = number | number[];
export type RefUnitStats = {
  hp?: RefNum;
  ad?: RefNum;
  armor?: RefNum;
  mr?: RefNum;
  as?: RefNum;
  range?: RefNum;
  /** Start and maximum. */
  mana?: [number, number] | number[];
  crit?: RefNum;
  critDamage?: RefNum;
};
export type RefUnit = {
  name: string;
  cost: number;
  traits: string[];
  role?: string;
  stats?: RefUnitStats;
  ability?: { name: string; text: string; icon?: string };
};
export type RefBreakpoint = { count: number; style?: string | null; text: string };
export type RefTrait = { name: string; kind?: string; text?: string; breakpoints?: RefBreakpoint[] };
export type RefItem = { name: string; kind?: string; recipe?: string[]; stats?: Record<string, number>; text?: string };
export type RefAugment = { name: string; tier?: string | null; text?: string };
export type TftRef = {
  schema: number;
  patch: string;
  set?: number;
  lang: string;
  ddVersion?: string;
  fetchedAt?: string;
  translated?: boolean;
  /** Texts with no translation yet: they stay in Chinese. */
  missing?: number;
  units: Record<string, RefUnit>;
  traits: Record<string, RefTrait>;
  items: Record<string, RefItem>;
  augments: Record<string, RefAugment>;
};

/** What a hover card or a page shows: which thing, and for a trait the unit count that is active. */
export type RefKind = 'unit' | 'trait' | 'item' | 'augment';
export type RefTarget = { kind: RefKind; id: string; count?: number };

/** The ref file's language name for an app locale id (`zh-TW` is `zh_tw`). */
export const refLang = (locale: string) => locale.toLowerCase().replace('-', '_');

export const REF_LANGS = ['en', 'es', 'fr', 'ja', 'ko', 'ru', 'zh', 'zh_tw'] as const;

/**
 * The file to read for a patch and language: the language's own, else English (the doc's
 * fallback); undefined when the index lists no ref files for the patch or the section is off.
 */
export function refFile(index: TftIndex | null | undefined, patch: string, lang: string): { path: string; lang: string; missing: number } | undefined {
  if (!index || index.flags?.ref === false) return undefined;
  const entry = index.patches.find((p) => p.patch === patch)?.ref;
  if (!entry) return undefined;
  for (const l of lang === 'en' ? ['en'] : [lang, 'en']) {
    const e = entry[l];
    if (e?.file) return { path: e.file, lang: l, missing: e.missing ?? 0 };
  }
  return undefined;
}

export const refUnit = (ref: TftRef | null | undefined, id: string) => ref?.units?.[id];
export const refTrait = (ref: TftRef | null | undefined, id: string) => ref?.traits?.[id];
export const refItem = (ref: TftRef | null | undefined, id: string) => ref?.items?.[id];
export const refAugment = (ref: TftRef | null | undefined, id: string) => ref?.augments?.[id];

/** Whether the ref has an entry with something to say for the target. */
export function hasRef(ref: TftRef | null | undefined, kind: RefKind, id: string): boolean {
  if (!ref) return false;
  switch (kind) {
    case 'unit':
      return Boolean(ref.units?.[id]);
    case 'trait':
      return Boolean(ref.traits?.[id]);
    case 'item':
      return Boolean(ref.items?.[id]);
    default:
      return Boolean(ref.augments?.[id]);
  }
}

/** The breakpoint a unit count has reached: the highest one at or below it; null below the first. */
export function activeBreakpoint<T extends { count: number }>(bps: T[] | undefined, count: number | undefined): T | null {
  if (!bps?.length || count == null) return null;
  let best: T | null = null;
  for (const b of bps) if (b.count <= count && (!best || b.count > best.count)) best = b;
  return best;
}

/** A number without trailing zeros (0.6, 1.25, 1100). */
export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '-';
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/** A per-star array or a single number as text: `1100 / 1980 / 3564`, `0.6`. */
export function fmtStat(v: RefNum | undefined | null, sep = ' / '): string {
  if (v == null) return '';
  if (Array.isArray(v)) return v.length ? v.map(fmtNum).join(sep) : '';
  return fmtNum(v);
}

/** The rows of a unit's stats table, in the order shown; keys are translated by the caller (`tft.stat.<key>`). */
export type StatRow = { key: string; value: string; stars: boolean };
export function unitStatRows(stats: RefUnitStats | undefined): StatRow[] {
  if (!stats) return [];
  const rows: StatRow[] = [];
  const add = (key: string, v: RefNum | undefined | null, suffix = '') => {
    const s = fmtStat(v);
    if (s) rows.push({ key, value: s + suffix, stars: Array.isArray(v) && v.length > 1 });
  };
  add('hp', stats.hp);
  add('ad', stats.ad);
  add('armor', stats.armor);
  add('mr', stats.mr);
  add('as', stats.as);
  add('range', stats.range);
  if (stats.mana?.length) rows.push({ key: 'mana', value: stats.mana.map(fmtNum).join(' / '), stars: false });
  add('crit', stats.crit, '%');
  add('critDamage', stats.critDamage, '%');
  return rows;
}

/** Item stats are percentages for these keys (AP too: "+10% Ability Power" in the game), flat numbers for the rest (health, armor, MR, mana, range). See docs/tft-ref-format.md. */
const PERCENT = new Set(['ad', 'ap', 'as', 'crit', 'critDamage', 'omnivamp', 'dr']);
export const ITEM_STAT_ORDER = ['ad', 'ap', 'as', 'crit', 'critDamage', 'omnivamp', 'dr', 'hp', 'armor', 'mr', 'mana', 'range'];

/** An item's stats as `{ key, value: '+10%' }` pieces, in a fixed order; unknown keys last; zeros dropped. */
export function itemStatPieces(stats: Record<string, number> | undefined): { key: string; value: string }[] {
  if (!stats) return [];
  const keys = Object.keys(stats).filter((k) => typeof stats[k] === 'number' && stats[k] !== 0);
  const rank = (k: string) => {
    const i = ITEM_STAT_ORDER.indexOf(k);
    return i < 0 ? 99 : i;
  };
  keys.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return keys.map((k) => ({ key: k, value: `${stats[k] > 0 ? '+' : ''}${fmtNum(stats[k])}${PERCENT.has(k) ? '%' : ''}` }));
}

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff]/;
const KANA = /[\u3040-\u30ff]/;

/**
 * Whether a text is still the Chinese original in a language that should not show it: Chinese
 * characters in any language but zh and zh_tw, and in Japanese only when it has no kana at all.
 */
export function isUntranslated(text: string | undefined, lang: string): boolean {
  if (!text || lang === 'zh' || lang === 'zh_tw') return false;
  if (!HAN.test(text)) return false;
  return lang === 'ja' ? !KANA.test(text) : true;
}

/** Whether any text of an entry is untranslated. */
export function entryUntranslated(texts: (string | undefined)[], lang: string): boolean {
  return texts.some((x) => isUntranslated(x, lang));
}

/** Whether a ref entry's text contains every word of a search (case-insensitive); for the lists' search boxes. */
export function textMatches(words: string[], ...texts: (string | undefined)[]): boolean {
  if (!words.length) return true;
  const hay = texts
    .filter(Boolean)
    .join(' ')
    .replace(/<[^>]*>|%i:\w+%/g, ' ')
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** All the text of a unit, trait or item entry, for searching. */
export function refSearchText(kind: RefKind, e: RefUnit | RefTrait | RefItem | RefAugment | undefined): string[] {
  if (!e) return [];
  if (kind === 'unit') {
    const u = e as RefUnit;
    return [u.role, u.ability?.name, u.ability?.text].filter(Boolean) as string[];
  }
  if (kind === 'trait') {
    const tr = e as RefTrait;
    return [tr.text, ...(tr.breakpoints ?? []).map((b) => b.text)].filter(Boolean) as string[];
  }
  return [(e as RefItem | RefAugment).text].filter(Boolean) as string[];
}

/** The source line shown under full texts. */
export function refSource(lang: string, kind: RefKind): 'riot' | 'tencent' | 'translated' {
  if (kind === 'augment' && lang !== 'zh') return 'riot';
  return lang === 'zh' ? 'tencent' : 'translated';
}
