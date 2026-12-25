/**
 * TFT comp data: the shapes of the published files (`tools/tft/build.mjs`) and the pure helpers
 * the Comps screen uses (tier letters, level plans, names, search, sorts, freshness). No state
 * here, so everything is unit tested (`__tests__/tft.test.ts`); loading lives in `tft.svelte.ts`.
 */

/** The file format this app reads; a newer one asks for an app update. */
export const TFT_SCHEMA = 1;

export const TFT_TIERS = ['all', 'master', 'diamond', 'gold_emerald', 'below_gold'] as const;
export type TftBracket = (typeof TFT_TIERS)[number];

/** A file of the index (statistics, set data, history): read with `tftFile(path)`. */
export type TftFileRef = { file: string };
export type TftStatsRef = TftFileRef & { units: number; items: number; traits: number; augments: number };
export type TftTierEntry = { file: string; boards: number; comps: number; ranked: number; rankFloor: number; stats?: TftStatsRef };
export type TftHistoryRef = TftFileRef & { from: string; to: string; days: number };
/** One data source of a patch: Tencent's CN data (`cn`) or a Riot region (`kr`, `euw`, `na`, `riot` = the three together). */
export type TftSource = {
  /** `riot` for Riot regions; the CN entry has none. */
  source?: string;
  statDate: string;
  fetchedAt: string;
  /** Riot regions: matches behind the numbers. */
  matches?: number;
  /** Riot regions: how the players of the bracket were found. */
  bracketBasis?: string;
  tiers: Partial<Record<TftBracket, TftTierEntry>>;
};
export type TftIndex = {
  schema: number;
  current: string;
  updatedAt: string;
  /** Per-section kill switches: a section whose flag is false is hidden. */
  flags?: Record<string, boolean>;
  /** Daily history per region and rank bracket. */
  history?: Record<string, Partial<Record<TftBracket, TftHistoryRef>>>;
  patches: {
    patch: string;
    set: number;
    /** The set's static data (`<patch>/set.json`); `set` above stays the set number. */
    setData?: TftFileRef;
    /** The reference texts per language (`<patch>/ref/<lang>.json`, `docs/tft-ref-format.md`); `missing` = texts still in Chinese. */
    ref?: Record<string, { file: string; missing: number }>;
    ddVersion: string;
    sources: Record<string, TftSource>;
  }[];
};

export type TftTrait = { id: string; count: number; breakpoint: number; step: number; steps: number };
export type TftKeyUnit = { unit: string; share: number; /** Shares at 1, 2 and 3 stars, or the 3-star share alone (CN data). */ stars: number[]; items: number; avgPlace: number; top1?: number; top4: number; change?: number };
export type TftBuild = {
  core: string[];
  flex: string[];
  minorTraits: TftTrait[];
  carryItems: string[];
  assist?: { unit: string; items: string[] };
  boards: number;
  avgPlace: number;
  ci95: number;
  top1: number;
  top4: number;
  components: { list: { id: string; count: number; core: boolean }[]; notCrafted: string[] };
};
export type TftHex = { row: number; col: number; share: number; rate: number };
export type TftPositions = {
  rateKind: 'top4' | 'top1' | 'unknown';
  units: { unit: string; hexes: TftHex[] }[];
  boards?: { hexes: { unit: string; row: number; col: number }[]; share: number; rate: number }[];
};
export type TftComp = {
  id: string;
  tier: string;
  carry: string;
  traits: TftTrait[];
  boards: number;
  playRate: number;
  avgPlace: number;
  ci95: number;
  top1: number;
  top4: number;
  levels: { level: number; boards: number; avgPlace: number; share: number }[];
  keyUnits: TftKeyUnit[];
  builds: TftBuild[];
  hiddenBuilds: number;
  augments: { id: string; boards: number; avgPlace: number; byPick: number[] }[];
  unitItems: { unit: string; items: { id: string; boards: number; avgPlace: number }[] }[];
  itemHolders: { kind: string; item: string; holders: { unit: string; boards: number; avgPlace: number; top1: number; top4: number }[] }[];
  byLevel: { level: number; avgPlace: number; boards: { units: string[]; traits: TftTrait[]; boards: number; avgPlace: number; top1: number; top4: number }[] }[];
  unknownRows: unknown[];
  ranked: boolean;
  positions?: TftPositions;
  /** The most common boards at each player level (3 to 9), with what changed since the level before. */
  transitions?: TftTransition[];
};
export type TftTransition = {
  level: number;
  boards: { units: string[]; added: string[]; dropped: string[]; share: number; rate: number; n: number }[];
};
export type TftTierData = {
  schema: number;
  source: string;
  region: string;
  queue: number;
  set: number;
  patch: string;
  ddVersion: string;
  window: string;
  statDate: string;
  fetchedAt: string;
  floors: { comp: number; build: number; option: number };
  tier: TftBracket;
  boards: number;
  boardsEstimated: boolean;
  /** Riot regions: how the bracket's players were found (English text from the pipeline). */
  bracketBasis?: string;
  covered: number;
  rankFloor: number;
  hidden: { small: number; failed: number; unknownIds: number; otherPatch: number };
  comps: TftComp[];
  /** Optional: the bracket's average place over all boards, when the pipeline publishes it (else computed from the ranked comps). */
  baselinePlace?: number;
};

/** A statistics row is `ranked` when its (estimated) boards reach the floor; smaller rows are listed, marked. */
export type TftItemKind = 'item' | 'emblem' | 'radiant' | 'artifact' | 'component' | 'support' | 'unique' | 'other';
export type TftTraitStyle = 'bronze' | 'silver' | 'gold' | 'prismatic' | 'unique';
export type TftUnitStat = {
  unit: string;
  cost: number;
  avgPlace: number;
  top1: number;
  top4: number;
  /** Share of all unit appearances on final boards (adds up to 1 over all units), not of boards. */
  playRate: number;
  /** Estimated boards with the unit (playRate x the tier's boards x boards' mean unit count). */
  boards: number | null;
  /** Average place now minus the previous patch's (negative = better); null without one. */
  change: number | null;
  ranked: boolean;
  traits: string[];
  /** Rolled up from the listed comps: share of the unit's boards in them, n = boards. */
  items: { item: string; share: number; avgPlace: number; n: number }[];
  /** The carry's full 3-item builds in the listed comps, most played first. */
  builds: { items: string[]; share: number; avgPlace: number; n: number }[];
};
export type TftItemStat = {
  item: string;
  kind: TftItemKind;
  avgPlace: number;
  top1: number;
  top4: number;
  playRate: number;
  boards: number | null;
  change: number | null;
  ranked: boolean;
  /** Tencent's three most common holders over all boards. */
  topHolders: string[];
  holders: { unit: string; share: number; avgPlace: number; n: number }[];
};
export type TftTraitStat = {
  trait: string;
  levels: { count: number; style: TftTraitStyle | null; avgPlace: number; top1: number; top4: number; playRate: number | null; boards: number; ranked: boolean }[];
};
/** Augments carry average place and pick share only: no top 1, top 4 or win rate, ever. */
export type TftAugmentStat = {
  augment: string;
  tier: 'silver' | 'gold' | 'prismatic' | null;
  /** Average place by pick slot; `n` is the augment's boards (Tencent has no per-pick counts). */
  byPick: { pick: 1 | 2 | 3; avgPlace: number; n: number }[];
  avgPlace: number;
  /** Share of the listed comps' boards that took it. */
  share: number | null;
  n: number;
  ranked: boolean;
};
export type TftStats = {
  schema: number;
  source: string;
  region: string;
  queue: number;
  set: number;
  patch: string;
  ddVersion: string;
  window: string;
  statDate: string;
  fetchedAt: string;
  floors: { comp: number; build: number; option: number };
  tier: TftBracket;
  boards: number | null;
  boardsEstimated: boolean;
  bracketBasis?: string;
  estimates: { unitsPerBoard: number; itemsPerBoard: number };
  /** What a rate's denominator is, by field path. */
  rateKinds: Record<string, string>;
  covered: number;
  /** Parts Tencent did not answer (`units:7`, `items`, `rankings` for a bracket without rankings). */
  missing: string[];
  hidden: { unknownIds: number };
  units: TftUnitStat[];
  items: TftItemStat[];
  traits: TftTraitStat[];
  augments: TftAugmentStat[];
};
export type TftSet = {
  schema: number;
  source: string;
  region: string;
  set: number;
  patch: string;
  ddVersion: string;
  staticTime: string | null;
  fetchedAt: string;
  units: { unit: string; cost: number; traits: string[] }[];
  traits: { trait: string; breakpoints: { count: number; style: TftTraitStyle | null }[] }[];
  items: { item: string; kind: TftItemKind; recipe?: [string, string] }[];
  augments: { augment: string; tier: 'silver' | 'gold' | 'prismatic' | null }[];
};
/** [avgPlace, playRate, boards]; boards is null for days learned afterwards. */
export type TftDayRow = [number, number | null, number | null];
export type TftHistory = {
  schema: number;
  region: string;
  tier: TftBracket;
  fetchedAt: string;
  rows: string[];
  from: string | null;
  to: string | null;
  /** Oldest first, at most 90; each day names its patch. Comps only exist for days since the first run. */
  days: { date: string; patch: string; comps: Record<string, TftDayRow>; units: Record<string, TftDayRow> }[];
};

/** Names for an id, by kind; '' when unknown. */
export type NameOf = (kind: 'unit' | 'trait' | 'item' | 'augment', id: string) => string;

/** Boards-weighted mean place of the ranked comps: what "average" means inside one bracket. */
export function baseline(comps: TftComp[]): number {
  const r = comps.filter((c) => c.ranked);
  const n = r.reduce((s, c) => s + c.boards, 0);
  return n ? r.reduce((s, c) => s + c.avgPlace * c.boards, 0) / n : 4.5;
}

export type TierLetter = 'S' | 'A' | 'B' | 'C' | 'D';

/**
 * Tier letter of a comp that has enough boards (`ranked`), from how far its pessimistic place
 * (avg place + ci95, so a noisy comp does not look better than it is) beats the bracket's
 * baseline: 1.0 places or more = S, 0.4 = A, -0.2 = B, -0.8 = C, worse = D. Comps below the
 * floor get no letter (null). Fixed steps, not percentiles, so a patch with weak comps shows
 * few S, like MetaTFT's tiers.
 */
export function tierLetter(avgPlace: number, ci95: number, base: number, ranked = true): TierLetter | null {
  if (!ranked) return null;
  const d = base - (avgPlace + ci95);
  if (d >= 1.0) return 'S';
  if (d >= 0.4) return 'A';
  if (d >= -0.2) return 'B';
  if (d >= -0.8) return 'C';
  return 'D';
}

/** Share of a unit's boards that run it at 3 stars, 0 without data. */
export function threeStarShare(stars: number[] | undefined): number {
  return (stars?.length === 1 ? stars[0] : stars?.[2]) ?? 0;
}

export type LevelPlan = { kind: 'reroll' | 'fast8' | 'fast9' | 'level'; level: number };

/**
 * The comp's plan: the level most boards ended on (`levels`). Reroll when its carry is 3-star
 * on at least half of the boards and that level is 7 or lower; otherwise fast 8 (level 8),
 * fast 9 (9 and 10), or plain "Lvl N" below 8. Null when there is no level data.
 */
export function levelPlan(comp: Pick<TftComp, 'levels' | 'carry' | 'keyUnits'>, costOf: (unit: string) => number = () => 0): LevelPlan | null {
  if (!comp.levels.length) return null;
  const top = comp.levels.reduce((a, b) => (b.share > a.share ? b : a));
  const carry = comp.keyUnits.find((k) => k.unit === comp.carry);
  // A carry that ends 3-star most of the time is rolled for at the level that fits its cost (the
  // usual 1-cost at 5, 2-cost at 6, 3-cost at 7), whatever level the game ends on.
  const cost = costOf(comp.carry);
  if (carry && threeStarShare(carry.stars) >= 0.5 && cost >= 1 && cost <= 3) return { kind: 'reroll', level: cost + 4 };
  if (top.level >= 9) return { kind: 'fast9', level: top.level };
  if (top.level === 8) return { kind: 'fast8', level: top.level };
  return { kind: 'level', level: top.level };
}

/** Comp name: its main trait and its carry, in the UI language ("Glitter Bomb Kobuko"). */
export function compName(comp: Pick<TftComp, 'traits' | 'carry'>, nameOf: NameOf): string {
  const main = comp.traits.find((t) => !t.id.endsWith('_UniqueTrait')) ?? comp.traits[0];
  const carry = nameOf('unit', comp.carry) || comp.carry;
  const trait = main ? nameOf('trait', main.id) || main.id : '';
  return trait ? `${trait} ${carry}` : carry;
}

function buildUnitItems(comp: TftComp, unit: string, build: TftBuild | undefined): string[] | undefined {
  if (unit === comp.carry && build?.carryItems.length) return build.carryItems;
  return build?.assist?.unit === unit ? build.assist.items : undefined;
}

/** The assigned loadout if available, otherwise the unit's most played individual items. */
export function compUnitItems(comp: TftComp, unit: string, build: TftBuild | undefined = comp.builds[0]): string[] {
  const assigned = buildUnitItems(comp, unit, build);
  if (assigned?.length) return assigned.slice(0, 3);
  const items = comp.unitItems.find((x) => x.unit === unit)?.items ?? [];
  return items.toSorted((a, b) => b.boards - a.boards).slice(0, 3).map((item) => item.id);
}

/** The list preview keeps its source order within assigned, suggested and unequipped units. */
export function compLineup(comp: TftComp, build: TftBuild | undefined = comp.builds[0]) {
  const units = build
    ? [...build.core.map((u) => ({ u, core: true })), ...build.flex.map((u) => ({ u, core: false }))]
    : comp.keyUnits.map((k) => ({ u: k.unit, core: true }));
  return units.map(({ u, core }) => {
    const items = compUnitItems(comp, u, build);
    return { u, core, items, suggested: items.length > 0 && !buildUnitItems(comp, u, build)?.length };
  }).sort((a, b) => Number(!a.items.length) - Number(!b.items.length) || Number(a.suggested) - Number(b.suggested));
}

/** Every id of a comp that a search can match: units, traits, items and augments. */
function compTerms(c: TftComp, nameOf: NameOf): string[] {
  const out: string[] = [];
  const add = (kind: Parameters<NameOf>[0], id: string) => out.push(nameOf(kind, id) || id);
  add('unit', c.carry);
  c.traits.forEach((t) => add('trait', t.id));
  c.keyUnits.forEach((k) => add('unit', k.unit));
  for (const b of c.builds) {
    [...b.core, ...b.flex].forEach((u) => add('unit', u));
    b.minorTraits.forEach((t) => add('trait', t.id));
    b.carryItems.forEach((i) => add('item', i));
    b.assist?.items.forEach((i) => add('item', i));
  }
  c.unitItems.forEach((u) => u.items.forEach((i) => add('item', i.id)));
  c.augments.forEach((a) => add('augment', a.id));
  return out;
}

/** Match every word against the displayed guide name, units, traits, items and augments. */
export function searchComps(comps: TftComp[], query: string, nameOf: NameOf, guideName?: (id: string) => string): TftComp[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return comps;
  return comps.filter((c) => {
    const terms = compTerms(c, nameOf).map((s) => s.toLowerCase());
    if (guideName) terms.push(guideName(c.id).toLowerCase());
    return words.every((w) => terms.some((s) => s.includes(w)));
  });
}

export type TftSort = 'place' | 'top4' | 'top1' | 'playRate' | 'boards';
export const TFT_SORTS: TftSort[] = ['place', 'top4', 'top1', 'playRate', 'boards'];

/** A sorted copy: comps with enough boards first, then by the chosen number (place: lowest first). */
export function sortComps(comps: TftComp[], by: TftSort): TftComp[] {
  const key = (c: TftComp) => (by === 'place' ? -c.avgPlace : by === 'top4' ? c.top4 : by === 'top1' ? c.top1 : by === 'playRate' ? c.playRate : c.boards);
  return [...comps].sort((a, b) => Number(b.ranked) - Number(a.ranked) || key(b) - key(a) || b.boards - a.boards);
}

/** Older than this and the data is called stale. */
export const STALE_MS = 36 * 3600_000;

/** Whether the numbers are old: the backend said so (a cached copy, no connection), or the fetch is older than 36 h. */
export function isStale(fetchedAt: string | number | undefined, backendStale = false, now = Date.now()): boolean {
  if (backendStale) return true;
  const at = typeof fetchedAt === 'number' ? fetchedAt : Date.parse(fetchedAt ?? '');
  return !Number.isFinite(at) || now - at > STALE_MS;
}

/** The newest patch first (16.24 above 16.9). */
export function comparePatch(a: string, b: string): number {
  const [a1, a2] = a.split('.').map(Number);
  const [b1, b2] = b.split('.').map(Number);
  return b1 - a1 || b2 - a2;
}

/** A rate (0..1) as a percent with one decimal: "55.4". */
export function ratePct(r: number): string {
  return (r * 100).toFixed(1);
}

/** Heat for the positioning board: 0..1 of the biggest share on the board. */
export function heat(share: number, max: number): number {
  return max > 0 ? Math.min(1, Math.max(0, share / max)) : 0;
}

/** Unit cost frame colors, 1 to 5 (Set 19 hex frames). */
export const COST_COLOR: Record<number, string> = {
  1: '#9aa4b0',
  2: '#3fbf7a',
  3: '#4a90e2',
  4: '#b266e8',
  5: '#f2b53d',
};

export type TraitTone = 'bronze' | 'silver' | 'gold' | 'prismatic' | 'unique';

/** The colour step of a trait at its breakpoint: first = bronze, last of four or more = prismatic, one step only = unique. */
export function traitTone(step: number, steps: number): TraitTone {
  if (steps <= 1) return 'unique';
  if (step <= 1) return 'bronze';
  if (steps >= 4 && step >= steps) return 'prismatic';
  if (step >= steps || (steps >= 4 && step === steps - 1)) return 'gold';
  return 'silver';
}

/** The star level most boards run a unit at (1 to 3); 0 without data, or when only a 3-star share under half is known. */
export function modalStar(stars: number[] | undefined): number {
  if (!stars?.length) return 0;
  if (stars.length === 1) return threeStarShare(stars) >= 0.5 ? 3 : 0;
  let best = 0;
  stars.forEach((s, i) => {
    if (s > stars[best]) best = i;
  });
  return stars[best] > 0 ? best + 1 : 0;
}

/** "+0.12" or "-0.12": a signed number with fixed decimals. */
export function signed(n: number, digits = 2): string {
  const s = n.toFixed(digits);
  return n > 0 ? `+${s}` : s;
}

/** The region of Tencent's CN data, the default; every other region is Riot's. */
export const CN_REGION = 'cn';
/** Riot regions the pipeline publishes: three ladders and their sum. */
export const RIOT_REGIONS = ['kr', 'euw', 'na', 'riot'] as const;
/** With only the kill switch on (no admin), a Riot region needs this many boards in its master bracket... */
export const RIOT_MIN_BOARDS = 2000;
/** ...and at least this many comps. */
export const RIOT_MIN_COMPS = 1;

export const isRiotRegion = (region: string) => region !== CN_REGION;

/** A bracket the index lists for a region and patch. */
export function tierEntry(index: TftIndex | null, patch: string, region: string, tier: TftBracket): TftTierEntry | undefined {
  return index?.patches.find((p) => p.patch === patch)?.sources[region]?.tiers[tier];
}

/** Where the index says a bracket's statistics file is (undefined when the pipeline has none). */
export function statsPath(index: TftIndex | null, patch: string, region: string, tier: TftBracket): string | undefined {
  return tierEntry(index, patch, region, tier)?.stats?.file;
}

/**
 * The regions the picker offers, CN first. Riot regions are hidden from players until Riot's
 * Production key is in: they show with the admin switch on (every listed one, so the prototype can
 * be shown), or when the index's `riotRegions` flag is true and the region's master bracket in the
 * current patch has enough boards and comps.
 */
export function availableRegions(index: TftIndex | null, admin: boolean): string[] {
  const out = [CN_REGION];
  if (!index) return out;
  const flag = index.flags?.riotRegions === true;
  if (!admin && !flag) return out;
  const patch = index.patches.find((p) => p.patch === index.current) ?? index.patches[0];
  for (const r of RIOT_REGIONS) {
    const m = patch?.sources[r]?.tiers.master;
    if (admin ? Boolean(m) : Boolean(m && m.boards >= RIOT_MIN_BOARDS && m.comps >= RIOT_MIN_COMPS)) out.push(r);
  }
  return out;
}

/** The stored region when it is on offer, else CN. */
export function resolveRegion(stored: string | null | undefined, available: string[]): string {
  return stored && available.includes(stored) ? stored : CN_REGION;
}

/** A Riot region has one bracket (Master+); CN has the pick. */
export function bracketFor(region: string, picked: TftBracket): TftBracket {
  return isRiotRegion(region) ? 'master' : picked;
}

/** The region saved last, or null. */
export function readStoredRegion(storage: Pick<Storage, 'getItem'> | undefined): string | null {
  try {
    const v = storage?.getItem('tft-region');
    return v && /^[a-z]+$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** Whether a statistics rate counts boards (Riot) rather than unit or item appearances (Tencent). Read from the file's `rateKinds`. */
export function ratesAreBoards(stats: Pick<TftStats, 'rateKinds'> | undefined, field: 'units' | 'items' | 'traits'): boolean {
  return stats?.rateKinds?.[`${field}.playRate`] === 'boards';
}

/** The set data file of a patch. */
export function setPath(index: TftIndex | null, patch: string): string | undefined {
  return index?.patches.find((p) => p.patch === patch)?.setData?.file;
}

/** The daily history file of a bracket (spans patches). */
export function historyPath(index: TftIndex | null, region: string, tier: TftBracket): string | undefined {
  return index?.history?.[region]?.[tier]?.file;
}

/**
 * A history series: one value per day for an id, oldest first, with the day's patch.
 * `field` picks avgPlace (0) or playRate (1); days without the id are skipped.
 */
export function series(h: TftHistory, kind: 'units' | 'comps', id: string, field: 0 | 1 = 0): { date: string; patch: string; value: number }[] {
  const out: { date: string; patch: string; value: number }[] = [];
  for (const d of h.days) {
    const v = d[kind][id]?.[field];
    if (v != null) out.push({ date: d.date, patch: d.patch, value: v });
  }
  return out;
}
