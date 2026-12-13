/**
 * Pure helpers of the TFT Units, Items, Traits, Augments and Trends pages: sorting, filtering,
 * the Item Assistant (what fits the items and components a player holds), risers and fallers
 * over the daily history, and the routes of the pages. No state, so all of it is unit tested
 * (`__tests__/tft-stats.test.ts`).
 */
import type { NameOf, TftAugmentStat, TftBracket, TftComp, TftHistory, TftItemKind, TftItemStat, TftSet, TftUnitStat } from './tft';

// ---- sorting and filtering --------------------------------------------------------------

export type StatSort = 'place' | 'top4' | 'top1' | 'playRate' | 'change';
export const STAT_SORTS: StatSort[] = ['place', 'top4', 'top1', 'playRate', 'change'];

type Sortable = { avgPlace: number; top4: number; top1: number; playRate: number; change: number | null; ranked: boolean };

/** The value a row is ordered by, bigger = earlier. Change: most improved (most negative) first; none sorts last. */
function keyOf(r: Sortable, by: StatSort): number {
  switch (by) {
    case 'place':
      return -r.avgPlace;
    case 'top4':
      return r.top4;
    case 'top1':
      return r.top1;
    case 'playRate':
      return r.playRate;
    case 'change':
      return r.change == null ? -Infinity : -r.change;
  }
}

/** A sorted copy: rows with enough boards first, then by the chosen number, then by play rate. */
export function sortStats<T extends Sortable>(rows: T[], by: StatSort): T[] {
  return [...rows].sort((a, b) => {
    const ka = keyOf(a, by);
    const kb = keyOf(b, by);
    const key = ka === kb ? 0 : ka === -Infinity ? 1 : kb === -Infinity ? -1 : kb - ka;
    return Number(b.ranked) - Number(a.ranked) || key || b.playRate - a.playRate;
  });
}

/** Words of a search box, lower case. */
const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
const hits = (terms: string[], q: string) => {
  const w = words(q);
  const low = terms.map((s) => s.toLowerCase());
  return w.every((x) => low.some((s) => s.includes(x)));
};

/** The costs present in the units (the cost chips: 1 to 5, and 7 when a set has such units). */
export function costsOf(units: Pick<TftUnitStat, 'cost'>[]): number[] {
  return [...new Set(units.map((u) => u.cost))].sort((a, b) => a - b);
}

/** Units of the chosen costs (none chosen = all) whose name, trait or best item names contain every word of the query. */
/** `extra`: more searchable text of an id (the reference descriptions), matched like the names. */
export type ExtraText = (id: string) => string[];
export function filterUnits(units: TftUnitStat[], costs: number[], query: string, nameOf: NameOf, extra?: ExtraText): TftUnitStat[] {
  return units.filter((u) => {
    if (costs.length && !costs.includes(u.cost)) return false;
    if (!words(query).length) return true;
    return hits([nameOf('unit', u.unit) || u.unit, ...u.traits.map((x) => nameOf('trait', x) || x), ...u.items.map((i) => nameOf('item', i.item) || i.item), ...(extra?.(u.unit) ?? [])], query);
  });
}

/** The item kinds present, in the order the page lists them. */
const KIND_ORDER: TftItemKind[] = ['item', 'emblem', 'radiant', 'artifact', 'support', 'unique', 'component', 'other'];
export function kindsOf(items: Pick<TftItemStat, 'kind'>[]): TftItemKind[] {
  const have = new Set(items.map((i) => i.kind));
  return [...KIND_ORDER.filter((k) => have.has(k)), ...[...have].filter((k) => !KIND_ORDER.includes(k))];
}

/** Items of a kind ('all' = every kind) whose name or best holders' names contain every word. */
export function filterItems(items: TftItemStat[], kind: TftItemKind | 'all', query: string, nameOf: NameOf, extra?: ExtraText): TftItemStat[] {
  return items.filter((i) => {
    if (kind !== 'all' && i.kind !== kind) return false;
    if (!words(query).length) return true;
    return hits([nameOf('item', i.item) || i.item, ...i.holders.map((h) => nameOf('unit', h.unit) || h.unit), ...(extra?.(i.item) ?? [])], query);
  });
}

export type AugmentSort = 'place' | 'share';
export type AugmentTier = 'silver' | 'gold' | 'prismatic';
export const AUGMENT_TIERS: AugmentTier[] = ['silver', 'gold', 'prismatic'];

/** Augments of the chosen tiers (none = all) whose name contains every word. */
export function filterAugments(rows: TftAugmentStat[], tiers: AugmentTier[], query: string, nameOf: NameOf, extra?: ExtraText): TftAugmentStat[] {
  return rows.filter((a) => (!tiers.length || (a.tier != null && tiers.includes(a.tier))) && (!words(query).length || hits([nameOf('augment', a.augment) || a.augment, ...(extra?.(a.augment) ?? [])], query)));
}

/** Augments by average place (lowest first) or pick share; rows with enough boards first. Never top 1 or top 4. */
export function sortAugments(rows: TftAugmentStat[], by: AugmentSort): TftAugmentStat[] {
  return [...rows].sort((a, b) => Number(b.ranked) - Number(a.ranked) || (by === 'place' ? a.avgPlace - b.avgPlace : (b.share ?? -1) - (a.share ?? -1)) || b.n - a.n);
}

/** Average place at a pick slot (1 to 3), or undefined. */
export function pickPlace(a: TftAugmentStat, pick: 1 | 2 | 3): { avgPlace: number; n: number } | undefined {
  const p = a.byPick.find((x) => x.pick === pick);
  return p ? { avgPlace: p.avgPlace, n: p.n } : undefined;
}

/** Change of average place as a direction: better (lower place), worse, or flat/unknown. */
export function changeDir(change: number | null | undefined, eps = 0.005): 'better' | 'worse' | 'flat' | 'none' {
  if (change == null || !Number.isFinite(change)) return 'none';
  return change < -eps ? 'better' : change > eps ? 'worse' : 'flat';
}

// ---- recipes and the Item Assistant ----------------------------------------------------

/** The recipe of an item from the set file ([] for components and unknown items). */
export function recipeOf(set: Pick<TftSet, 'items'> | undefined, item: string): [string, string] | undefined {
  return set?.items.find((i) => i.item === item)?.recipe;
}

export const isComponent = (set: Pick<TftSet, 'items'> | undefined, id: string) => set?.items.find((i) => i.item === id)?.kind === 'component' || id.startsWith('DA_Component_');

/** The completed items a component goes into. */
export function buildsInto(set: Pick<TftSet, 'items'> | undefined, component: string): string[] {
  return (set?.items ?? []).filter((i) => i.recipe?.includes(component)).map((i) => i.item);
}

export type Fit = 'have' | 'craft' | 'part' | 'none';
/** Fit rank, best first. */
const FIT_RANK: Record<Fit, number> = { have: 0, craft: 1, part: 2, none: 3 };

/**
 * How one completed item relates to what the player holds (completed items and components, a
 * pool: each piece is used once). `have`: the item itself is held. `craft`: both of its
 * components are held. `part`: one is. Components not used by `skip` items are left to this one.
 */
export function fitOf(item: string, held: string[], set: Pick<TftSet, 'items'> | undefined): Fit {
  const pool = [...held];
  const take = (id: string) => {
    const i = pool.indexOf(id);
    if (i < 0) return false;
    pool.splice(i, 1);
    return true;
  };
  if (take(item)) return 'have';
  const r = recipeOf(set, item);
  if (!r) return 'none';
  const a = pool.indexOf(r[0]);
  if (a >= 0) {
    pool.splice(a, 1);
    if (pool.includes(r[1])) return 'craft';
    return 'part';
  }
  return pool.includes(r[1]) ? 'part' : 'none';
}

/**
 * How a whole build (up to three items) fits the held pieces: each held piece goes to one item
 * of the build only. Items held outright first, then the ones both of whose components are
 * held, then the ones with one component. Returns the fit per item (in the build's order) and a
 * score (have 3, craft 2, part 1 each) for ranking.
 */
export function fitBuild(items: string[], held: string[], set: Pick<TftSet, 'items'> | undefined): { fits: Fit[]; score: number } {
  const pool = [...held];
  const fits: Fit[] = items.map(() => 'none');
  const use = (id: string) => {
    const i = pool.indexOf(id);
    if (i < 0) return false;
    pool.splice(i, 1);
    return true;
  };
  items.forEach((it, k) => {
    if (use(it)) fits[k] = 'have';
  });
  items.forEach((it, k) => {
    if (fits[k] !== 'none') return;
    const r = recipeOf(set, it);
    if (r && pool.includes(r[0]) && (r[0] === r[1] ? pool.filter((x) => x === r[0]).length >= 2 : pool.includes(r[1]))) {
      use(r[0]);
      use(r[1]);
      fits[k] = 'craft';
    }
  });
  items.forEach((it, k) => {
    if (fits[k] !== 'none') return;
    const r = recipeOf(set, it);
    if (r && (use(r[0]) || use(r[1]))) fits[k] = 'part';
  });
  const score = fits.reduce((s, f) => s + (f === 'have' ? 3 : f === 'craft' ? 2 : f === 'part' ? 1 : 0), 0);
  return { fits, score };
}

/**
 * The Item Assistant on a unit's best items: with nothing held the list is untouched; otherwise
 * only the items that fit, best fit first, then in the given order (the list is already by share).
 */
export function assistItems<T extends { item: string }>(rows: T[], held: string[], set: Pick<TftSet, 'items'> | undefined): { row: T; fit: Fit }[] {
  const all = rows.map((row, i) => ({ row, fit: held.length ? fitOf(row.item, held, set) : ('none' as Fit), i }));
  if (!held.length) return all.map(({ row, fit }) => ({ row, fit }));
  return all
    .filter((x) => x.fit !== 'none')
    .sort((a, b) => FIT_RANK[a.fit] - FIT_RANK[b.fit] || a.i - b.i)
    .map(({ row, fit }) => ({ row, fit }));
}

/** The Item Assistant on a unit's 3-item builds: builds that use at least one held piece, best fit first. */
export function assistBuilds<T extends { items: string[] }>(rows: T[], held: string[], set: Pick<TftSet, 'items'> | undefined): { row: T; fits: Fit[]; score: number }[] {
  const all = rows.map((row, i) => ({ row, ...(held.length ? fitBuild(row.items, held, set) : { fits: row.items.map(() => 'none' as Fit), score: 0 }), i }));
  if (!held.length) return all.map(({ row, fits, score }) => ({ row, fits, score }));
  return all
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ row, fits, score }) => ({ row, fits, score }));
}

/** The components of the set (the Item Assistant's picker), in the set file's order. */
export function componentsOf(set: Pick<TftSet, 'items'> | undefined): string[] {
  return (set?.items ?? []).filter((i) => i.kind === 'component').map((i) => i.item);
}

/** The completed items of the set that can be held outright (not components, emblems included), sorted by name. */
export function completedOf(set: Pick<TftSet, 'items'> | undefined, nameOf: NameOf): string[] {
  return (set?.items ?? [])
    .filter((i) => i.kind !== 'component')
    .map((i) => i.item)
    .sort((a, b) => (nameOf('item', a) || a).localeCompare(nameOf('item', b) || b));
}

// ---- comps that use a unit or an item --------------------------------------------------

/** Comps a unit is a key unit of, most played first (ranked comps before small ones). */
export function compsWithUnit(comps: TftComp[], unit: string): { comp: TftComp; share: number; avgPlace: number }[] {
  return comps
    .flatMap((comp) => {
      const k = comp.keyUnits.find((x) => x.unit === unit);
      return k ? [{ comp, share: k.share, avgPlace: k.avgPlace }] : [];
    })
    .sort((a, b) => Number(b.comp.ranked) - Number(a.comp.ranked) || b.share * b.comp.boards - a.share * a.comp.boards);
}

/** Comps that build an item: through their holders list or a build's carry items; boards = the holders' boards. */
export function compsWithItem(comps: TftComp[], item: string): { comp: TftComp; boards: number; avgPlace: number; holder: string | null }[] {
  const out: { comp: TftComp; boards: number; avgPlace: number; holder: string | null }[] = [];
  for (const comp of comps) {
    const h = comp.itemHolders.find((x) => x.item === item);
    if (h && h.holders.length) {
      const boards = h.holders.reduce((s, x) => s + x.boards, 0);
      const avg = boards ? h.holders.reduce((s, x) => s + x.avgPlace * x.boards, 0) / boards : comp.avgPlace;
      const best = h.holders.reduce((a, b) => (b.boards > a.boards ? b : a));
      out.push({ comp, boards, avgPlace: avg, holder: best.unit });
      continue;
    }
    const builds = comp.builds.filter((b) => b.carryItems.includes(item) || b.assist?.items.includes(item));
    if (builds.length) {
      const boards = builds.reduce((s, b) => s + b.boards, 0);
      out.push({ comp, boards, avgPlace: builds.reduce((s, b) => s + b.avgPlace * b.boards, 0) / (boards || 1), holder: comp.carry });
    }
  }
  return out.sort((a, b) => Number(b.comp.ranked) - Number(a.comp.ranked) || b.boards - a.boards);
}

// ---- traits ----------------------------------------------------------------------------

/** A trait's best avg place over its ranked breakpoints (Infinity without one): how the page orders traits. */
export function bestTraitPlace(t: { levels: { avgPlace: number; ranked: boolean }[] }): number {
  const r = t.levels.filter((l) => l.ranked);
  return r.length ? Math.min(...r.map((l) => l.avgPlace)) : Infinity;
}

/** The most boards over a trait's breakpoints (what "play rate" orders by). */
export function traitBoards(t: { levels: { boards: number }[] }): number {
  return Math.max(0, ...t.levels.map((l) => l.boards));
}

// ---- history: spans, risers and fallers -----------------------------------------------

export const SPANS = [3, 7, 14, 30] as const;
export type Span = (typeof SPANS)[number];
export type HistoryKind = 'units' | 'comps';

/** Whole days between two "YYYY-MM-DD" dates. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);
}

/** The days that have entries of a kind, oldest first. */
function daysWith(h: TftHistory, kind: HistoryKind) {
  return h.days.filter((d) => Object.keys(d[kind]).length > 0);
}

/** First date, last date and the day count a kind of history covers (null when it has none). */
export function historyCoverage(h: TftHistory | undefined, kind: HistoryKind): { from: string; to: string; days: number; span: number } | null {
  if (!h) return null;
  const d = daysWith(h, kind);
  if (!d.length) return null;
  const from = d[0].date;
  const to = d[d.length - 1].date;
  return { from, to, days: d.length, span: daysBetween(from, to) };
}

/** The spans (3, 7, 14, 30 days) a kind's history reaches back over. */
export function availableSpans(h: TftHistory | undefined, kind: HistoryKind | 'any' = 'any'): Span[] {
  const cov = kind === 'any' ? [historyCoverage(h, 'units'), historyCoverage(h, 'comps')] : [historyCoverage(h, kind)];
  const best = Math.max(0, ...cov.map((c) => c?.span ?? 0));
  return SPANS.filter((s) => s <= best);
}

export type Mover = { id: string; from: number; to: number; delta: number; playFrom: number | null; playTo: number | null; boards: number | null; patchChange: boolean };

/**
 * Risers and fallers over `span` days: the latest day's average place against the day `span`
 * days before it (the closest day with the id, within a day of the target). `delta` is the place
 * change (negative = better); ids played under `minPlay` (a share, 0 to 1) on either day are left out, as a small sample moves a lot. `patchChange` marks a pair that sits on two patches. Needs the id
 * on both days; the others are left out. Returns null when the history is shorter than `span`.
 */
export function movers(h: TftHistory | undefined, kind: HistoryKind, span: number, minPlay = 0): { risers: Mover[]; fallers: Mover[]; from: string; to: string } | null {
  const cov = historyCoverage(h, kind);
  if (!h || !cov || cov.span < span) return null;
  const days = daysWith(h, kind);
  const last = days[days.length - 1];
  const target = days.reduce((best, d) => (Math.abs(daysBetween(d.date, last.date) - span) < Math.abs(daysBetween(best.date, last.date) - span) ? d : best), days[0]);
  if (Math.abs(daysBetween(target.date, last.date) - span) > 1) return null;
  const all: Mover[] = [];
  for (const [id, now] of Object.entries(last[kind])) {
    const then = target[kind][id];
    if (!then || now[0] == null || then[0] == null) continue;
    if ((now[1] != null && now[1] < minPlay) || (then[1] != null && then[1] < minPlay)) continue;
    all.push({ id, from: then[0], to: now[0], delta: Math.round((now[0] - then[0]) * 1000) / 1000, playFrom: then[1], playTo: now[1], boards: now[2], patchChange: target.patch !== last.patch });
  }
  all.sort((a, b) => a.delta - b.delta);
  return { risers: all.filter((m) => m.delta < 0), fallers: all.filter((m) => m.delta > 0).reverse(), from: target.date, to: last.date };
}

/** Index in a series where the patch changes (the new patch's first point), with its patch. */
export function patchBoundaries(points: { patch: string }[]): { index: number; patch: string }[] {
  const out: { index: number; patch: string }[] = [];
  for (let i = 1; i < points.length; i++) if (points[i].patch !== points[i - 1].patch) out.push({ index: i, patch: points[i].patch });
  return out;
}

// ---- routes ----------------------------------------------------------------------------

export type TftPageRoute =
  | { name: 'tftComps'; patch?: string; tier?: TftBracket; comp?: string }
  | { name: 'tftUnits'; patch?: string; tier?: TftBracket; unit?: string }
  | { name: 'tftItems'; patch?: string; tier?: TftBracket; item?: string }
  | { name: 'tftTraits'; patch?: string; tier?: TftBracket }
  | { name: 'tftAugments'; patch?: string; tier?: TftBracket }
  | { name: 'tftTrends'; tier?: TftBracket; kind?: HistoryKind; id?: string }
  | { name: 'tftBuilder'; code?: string }
  | { name: 'tftLists'; list?: string }
  | { name: 'tftTables' }
  | { name: 'tftRecipes'; item?: string };

/** The page name of the address's second part ("comps", "units"...), or undefined. */
const PAGE_OF: Record<string, TftPageRoute['name']> = { comps: 'tftComps', units: 'tftUnits', items: 'tftItems', traits: 'tftTraits', augments: 'tftAugments', trends: 'tftTrends', builder: 'tftBuilder', lists: 'tftLists', tables: 'tftTables', recipes: 'tftRecipes' };
export const TFT_PATH: Record<TftPageRoute['name'], string> = { tftComps: 'comps', tftUnits: 'units', tftItems: 'items', tftTraits: 'traits', tftAugments: 'augments', tftTrends: 'trends', tftBuilder: 'builder', tftLists: 'lists', tftTables: 'tables', tftRecipes: 'recipes' };
/** The `sectionOn` flag each page honours. */
export const TFT_FLAG: Record<TftPageRoute['name'], string> = { tftComps: 'comps', tftUnits: 'units', tftItems: 'items', tftTraits: 'traits', tftAugments: 'augments', tftTrends: 'trends', tftBuilder: 'builder', tftLists: 'lists', tftTables: 'tables', tftRecipes: 'recipes' };

export const isTftRoute = (name: string): name is TftPageRoute['name'] => name in TFT_PATH;

const dec = (s: string | undefined) => {
  if (!s) return undefined;
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** `tft/<page>/<patch>/<bracket>/<id>` (trends: `tft/trends/<bracket>/<units|comps>/<id>`), with or without the leading "#/". An unknown page opens Comps. */
export function tftRouteFrom(path: string): TftPageRoute {
  const [, page, a, b, c] = path.replace(/^#?\/?/, '').split('/');
  const name = PAGE_OF[page ?? ''] ?? 'tftComps';
  const tier = (v?: string) => (v || undefined) as TftBracket | undefined;
  switch (name) {
    case 'tftTrends':
      return { name, tier: tier(a), kind: b === 'units' || b === 'comps' ? b : undefined, id: b === 'units' || b === 'comps' ? dec(c) : undefined };
    case 'tftBuilder':
      return { name, code: a ? dec(a) : undefined };
    case 'tftLists':
      return { name, list: a ? dec(a) : undefined };
    case 'tftTables':
      return { name };
    case 'tftRecipes':
      return { name, item: a ? dec(a) : undefined };
    case 'tftUnits':
      return { name, patch: a || undefined, tier: tier(b), unit: dec(c) };
    case 'tftItems':
      return { name, patch: a || undefined, tier: tier(b), item: dec(c) };
    case 'tftTraits':
    case 'tftAugments':
      return { name, patch: a || undefined, tier: tier(b) };
    default:
      return { name: 'tftComps', patch: a || undefined, tier: tier(b), comp: dec(c) };
  }
}

/** The address hash of a TFT route: the inverse of `tftRouteFrom`. Trailing empty parts are dropped. */
export function tftPath(r: TftPageRoute): string {
  let parts: (string | undefined)[];
  switch (r.name) {
    case 'tftTrends':
      parts = [r.tier, r.kind, r.id && r.kind ? encodeURIComponent(r.id) : undefined];
      break;
    case 'tftBuilder':
      parts = [r.code ? encodeURIComponent(r.code) : undefined];
      break;
    case 'tftLists':
      parts = [r.list ? encodeURIComponent(r.list) : undefined];
      break;
    case 'tftRecipes':
      parts = [r.item ? encodeURIComponent(r.item) : undefined];
      break;
    case 'tftTables':
      parts = [];
      break;
    case 'tftUnits':
      parts = [r.patch, r.tier, r.unit ? encodeURIComponent(r.unit) : undefined];
      break;
    case 'tftItems':
      parts = [r.patch, r.tier, r.item ? encodeURIComponent(r.item) : undefined];
      break;
    case 'tftComps':
      parts = [r.patch, r.tier, r.comp ? encodeURIComponent(r.comp) : undefined];
      break;
    default:
      parts = [r.patch, r.tier];
  }
  while (parts.length && !parts[parts.length - 1]) parts.pop();
  return `#/tft/${TFT_PATH[r.name]}${parts.length ? '/' + parts.map((p) => p ?? '').join('/') : ''}`;
}
