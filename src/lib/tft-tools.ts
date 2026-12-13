/**
 * Pure logic of the TFT tools: the Team Builder's board (trait counting, share codes, a board from
 * a comp), the Comp Lists (tiers, share codes, storage migration) and the recipe grid. No state,
 * so all of it is unit tested (`__tests__/tft-tools.test.ts`); storage lives in `tft-tools.svelte.ts`.
 */
import { modalStar, traitTone, type TftComp, type TftItemKind, type TftSet, type TftTrait } from './tft';

// ---- the board -------------------------------------------------------------------------

export const ROWS = 4;
export const COLS = 7;
export const MAX_ITEMS = 3;
export const MAX_AUGMENTS = 3;
/** Most units a board can hold (one per hex). */
export const MAX_UNITS = ROWS * COLS;

export type Star = 1 | 2 | 3;
export type BoardUnit = { unit: string; row: number; col: number; star: Star; items: string[] };
export type Board = { set: number; units: BoardUnit[]; augments: string[] };

export const emptyBoard = (set = 0): Board => ({ set, units: [], augments: [] });
export const unitAt = (b: Board, row: number, col: number) => b.units.find((u) => u.row === row && u.col === col);
const inside = (row: number, col: number) => Number.isInteger(row) && Number.isInteger(col) && row >= 1 && row <= ROWS && col >= 1 && col <= COLS;

/** The next free hex, back row first (where a unit added without a target usually stands). */
export function freeHex(b: Board): { row: number; col: number } | null {
  for (const row of [4, 3, 2, 1])
    for (let col = 1; col <= COLS; col++) if (!unitAt(b, row, col)) return { row, col };
  return null;
}

/** A new board with a unit placed (at a hex, else the first free one; a taken hex is refused with null). */
export function placeUnit(b: Board, unit: string, at?: { row: number; col: number }): Board | null {
  const hex = at ?? freeHex(b);
  if (!hex || !inside(hex.row, hex.col) || unitAt(b, hex.row, hex.col)) return null;
  return { ...b, units: [...b.units, { unit, row: hex.row, col: hex.col, star: 1, items: [] }] };
}

/** Moves the unit on one hex to another: an empty hex takes it, a unit there swaps places. */
export function moveUnit(b: Board, from: { row: number; col: number }, to: { row: number; col: number }): Board {
  if (!inside(to.row, to.col) || (from.row === to.row && from.col === to.col)) return b;
  const a = unitAt(b, from.row, from.col);
  if (!a) return b;
  const o = unitAt(b, to.row, to.col);
  return {
    ...b,
    units: b.units.map((u) => (u === a ? { ...u, row: to.row, col: to.col } : u === o ? { ...u, row: from.row, col: from.col } : u)),
  };
}

export const removeAt = (b: Board, row: number, col: number): Board => ({ ...b, units: b.units.filter((u) => !(u.row === row && u.col === col)) });

export const setStar = (b: Board, row: number, col: number, star: Star): Board => ({ ...b, units: b.units.map((u) => (u.row === row && u.col === col ? { ...u, star } : u)) });

/** Adds an item to a unit (at most 3; the same completed item twice is allowed, as in the game). Null when full. */
export function addItem(b: Board, row: number, col: number, item: string): Board | null {
  const u = unitAt(b, row, col);
  if (!u || u.items.length >= MAX_ITEMS) return null;
  return { ...b, units: b.units.map((x) => (x === u ? { ...x, items: [...x.items, item] } : x)) };
}

export const removeItem = (b: Board, row: number, col: number, index: number): Board => ({
  ...b,
  units: b.units.map((u) => (u.row === row && u.col === col ? { ...u, items: u.items.filter((_, i) => i !== index) } : u)),
});

/** Toggles an augment (at most 3). Null when adding to a full list. */
export function toggleAugment(b: Board, id: string): Board | null {
  if (b.augments.includes(id)) return { ...b, augments: b.augments.filter((a) => a !== id) };
  return b.augments.length >= MAX_AUGMENTS ? null : { ...b, augments: [...b.augments, id] };
}

export const totalCost = (b: Board, costOf: (unit: string) => number) => b.units.reduce((s, u) => s + costOf(u.unit), 0);

// ---- traits ----------------------------------------------------------------------------

/** The trait an emblem item gives (matched by name, ignoring case: `DA_IllBeats19_Emblem` is `DA_Illbeats19`), or null. */
export function emblemTrait(item: string, set: Pick<TftSet, 'traits'> | undefined): string | null {
  if (!item.endsWith('_Emblem')) return null;
  const base = item.slice(0, -'_Emblem'.length).toLowerCase();
  return set?.traits.find((t) => t.trait.toLowerCase() === base)?.trait ?? null;
}

export type TraitRow = {
  id: string;
  count: number;
  /** The reached breakpoint (0 when the first is not reached). */
  breakpoint: number;
  /** The next breakpoint, null at the last. */
  next: number | null;
  /** Position of the reached breakpoint among the trait's (1-based), 0 when none. */
  step: number;
  steps: number;
  active: boolean;
};

/**
 * Every trait on the board with its count. Each distinct unit counts once however many copies stand
 * on the board; an emblem gives its holder the trait (no second count when the holder has it already,
 * and none for a copy of a unit already counted). Active traits first (higher step, then count), then the
 * ones one breakpoint short.
 */
export function countTraits(units: Pick<BoardUnit, 'unit' | 'items'>[], set: Pick<TftSet, 'units' | 'traits'> | undefined): TraitRow[] {
  if (!set) return [];
  const per = new Map<string, Set<string>>();
  for (const u of units) {
    const own = per.get(u.unit) ?? new Set(set.units.find((x) => x.unit === u.unit)?.traits ?? []);
    for (const it of u.items) {
      const tr = emblemTrait(it, set);
      if (tr) own.add(tr);
    }
    per.set(u.unit, own);
  }
  const counts = new Map<string, number>();
  for (const traits of per.values()) for (const tr of traits) counts.set(tr, (counts.get(tr) ?? 0) + 1);
  const rows: TraitRow[] = [];
  for (const [id, count] of counts) {
    const bps = (set.traits.find((x) => x.trait === id)?.breakpoints ?? []).map((b) => b.count).sort((a, b) => a - b);
    const reached = bps.filter((b) => b <= count);
    const next = bps.find((b) => b > count) ?? null;
    rows.push({ id, count, breakpoint: reached.length ? reached[reached.length - 1] : 0, next, step: reached.length, steps: bps.length, active: reached.length > 0 });
  }
  return rows.sort((a, b) => Number(b.active) - Number(a.active) || Number(a.steps <= 1) - Number(b.steps <= 1) || b.step / (b.steps || 1) - a.step / (a.steps || 1) || b.count - a.count || a.id.localeCompare(b.id));
}

/** A row as the comp screen's trait chip takes it. */
export const asTrait = (r: TraitRow): TftTrait => ({ id: r.id, count: r.count, breakpoint: r.breakpoint, step: r.step, steps: r.steps });
export const toneOf = (r: TraitRow) => traitTone(r.step, r.steps);

// ---- share codes -----------------------------------------------------------------------

const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((x) => (bin += String.fromCharCode(x)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = (s: string): string => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

/** The code part of whatever was pasted: a bare code, or a link / address ending in one. */
export function codeFrom(text: string): string {
  const last = text.trim().split(/\s+/).pop() ?? '';
  const tail = last.split('/').pop() ?? '';
  try {
    return decodeURIComponent(tail);
  } catch {
    return tail;
  }
}

const strip = (id: string) => (id.startsWith('DA_') ? id.slice(3) : id);
export const BOARD_PREFIX = 'TB1';
export const LIST_PREFIX = 'TL1';

/** `TB1.<base64url>` of `[set, [[unit, row, col, star, [items]]...], [augments]]`, ids without their `DA_`. */
export function encodeBoard(b: Board): string {
  const body = [b.set, b.units.map((u) => [strip(u.unit), u.row, u.col, u.star, u.items.map(strip)]), b.augments.map(strip)];
  return `${BOARD_PREFIX}.${b64(JSON.stringify(body))}`;
}

export type KnownIds = { units: Set<string>; items: Set<string>; augments: Set<string> };
export const knownOf = (set: Pick<TftSet, 'units' | 'items' | 'augments'> | undefined): KnownIds | undefined =>
  set ? { units: new Set(set.units.map((u) => u.unit)), items: new Set(set.items.map((i) => i.item)), augments: new Set(set.augments.map((a) => a.augment)) } : undefined;

export type DecodeResult = { ok: true; board: Board; dropped: string[]; otherSet: boolean } | { ok: false; error: 'empty' | 'format' | 'version' };

/**
 * Reads a board code. What the set (when known) does not list is dropped and named in `dropped`;
 * a code from another set still imports what it can (`otherSet`). Anything malformed is an error, never a throw.
 */
export function decodeBoard(text: string, known?: KnownIds, set?: number): DecodeResult {
  const raw = codeFrom(text);
  if (!raw) return { ok: false, error: 'empty' };
  const dot = raw.indexOf('.');
  if (dot < 0 || !/^TB\d+$/.test(raw.slice(0, dot))) return { ok: false, error: 'format' };
  if (raw.slice(0, dot) !== BOARD_PREFIX) return { ok: false, error: 'version' };
  let body: unknown;
  try {
    body = JSON.parse(unb64(raw.slice(dot + 1)));
  } catch {
    return { ok: false, error: 'format' };
  }
  if (!Array.isArray(body) || typeof body[0] !== 'number' || !Array.isArray(body[1]) || !Array.isArray(body[2])) return { ok: false, error: 'format' };
  const resolve = (id: unknown, pool: Set<string> | undefined): string | null => {
    if (typeof id !== 'string' || !id || id.length > 80) return null;
    if (!pool) return `DA_${id}`;
    return pool.has(`DA_${id}`) ? `DA_${id}` : pool.has(id) ? id : null;
  };
  const dropped: string[] = [];
  const units: BoardUnit[] = [];
  for (const e of body[1]) {
    if (!Array.isArray(e) || e.length < 4) {
      dropped.push('?');
      continue;
    }
    const [name, row, col, star, items] = e as [unknown, number, number, number, unknown];
    const unit = resolve(name, known?.units);
    if (!unit || !inside(row, col) || units.some((u) => u.row === row && u.col === col) || units.length >= MAX_UNITS) {
      dropped.push(typeof name === 'string' ? name : '?');
      continue;
    }
    const its: string[] = [];
    for (const i of Array.isArray(items) ? items : []) {
      const id = resolve(i, known?.items);
      if (id && its.length < MAX_ITEMS) its.push(id);
      else dropped.push(typeof i === 'string' ? i : '?');
    }
    units.push({ unit, row, col, star: star === 2 || star === 3 ? star : 1, items: its });
  }
  const augments: string[] = [];
  for (const a of body[2]) {
    const id = resolve(a, known?.augments);
    if (id && !augments.includes(id) && augments.length < MAX_AUGMENTS) augments.push(id);
    else dropped.push(typeof a === 'string' ? a : '?');
  }
  return { ok: true, board: { set: body[0], units, augments }, dropped, otherSet: set != null && body[0] !== set };
}

// ---- a board from a comp ---------------------------------------------------------------

/**
 * The board of a comp's main line-up: the units of its most common final board (else its first build's
 * core), each on its measured top hex (the most common formation's hex when that board has the unit,
 * else the unit's most used free hex; units with none go to free hexes back row first), at its
 * usual star level, holding its carry build or its most played items.
 */
export function boardFromComp(comp: TftComp, set: number): Board {
  const top = comp.levels.length ? comp.levels.reduce((a, b) => (b.share > a.share ? b : a)).level : undefined;
  const lv = comp.byLevel.find((l) => l.level === top && l.boards.length) ?? comp.byLevel.find((l) => l.boards.length);
  const names = lv?.boards[0]?.units ?? [...(comp.builds[0]?.core ?? []), ...(comp.builds[0]?.flex ?? [])];
  const list = [...new Set(names)].slice(0, MAX_UNITS);
  const formation = comp.positions?.boards?.[0]?.hexes ?? [];
  let board = emptyBoard(set);
  const rest: string[] = [];
  for (const unit of list) {
    const spots: { row: number; col: number }[] = [];
    const own = formation.find((h) => h.unit === unit);
    if (own) spots.push(own);
    spots.push(...(comp.positions?.units.find((u) => u.unit === unit)?.hexes ?? []));
    const spot = spots.find((h) => inside(h.row, h.col) && !unitAt(board, h.row, h.col));
    const next = spot ? placeUnit(board, unit, spot) : null;
    if (next) board = next;
    else rest.push(unit);
  }
  for (const unit of rest) board = placeUnit(board, unit) ?? board;
  const build = comp.builds[0];
  return {
    ...board,
    units: board.units.map((u) => {
      const items =
        u.unit === comp.carry && build?.carryItems.length
          ? build.carryItems
          : build?.assist?.unit === u.unit
            ? build.assist.items
            : (comp.unitItems.find((x) => x.unit === u.unit)?.items ?? []).slice().sort((a, b) => b.boards - a.boards).map((i) => i.id);
      const star = modalStar(comp.keyUnits.find((k) => k.unit === u.unit)?.stars);
      return { ...u, items: [...new Set(items)].slice(0, MAX_ITEMS), star: (star === 2 || star === 3 ? star : 1) as Star };
    }),
  };
}

// ---- unit and item pickers ---------------------------------------------------------------

/** Item kinds the builder offers, in the order of its chips (completed is the plain `item`). */
export const BUILDER_KINDS: TftItemKind[] = ['item', 'emblem', 'radiant', 'artifact', 'component'];

/** Items of a kind matching every word of the query by name. */
export function pickItems(set: Pick<TftSet, 'items'> | undefined, kind: TftItemKind, query: string, name: (id: string) => string): string[] {
  const w = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (set?.items ?? [])
    .filter((i) => i.kind === kind)
    .map((i) => i.item)
    .filter((id) => w.every((x) => name(id).toLowerCase().includes(x)))
    .sort((a, b) => name(a).localeCompare(name(b)));
}

/** Units filtered by cost (empty = all), one trait (null = any) and the words of a query (name or trait name), by cost then name. */
export function pickUnits(set: Pick<TftSet, 'units'> | undefined, costs: number[], trait: string | null, query: string, name: (unit: string) => string, traitName: (id: string) => string): TftSet['units'] {
  const w = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (set?.units ?? [])
    .filter((u) => (!costs.length || costs.includes(u.cost)) && (!trait || u.traits.includes(trait)))
    .filter((u) => {
      const terms = [name(u.unit), ...u.traits.map(traitName)].map((s) => s.toLowerCase());
      return w.every((x) => terms.some((s) => s.includes(x)));
    })
    .sort((a, b) => a.cost - b.cost || name(a.unit).localeCompare(name(b.unit)));
}

// ---- recipes ---------------------------------------------------------------------------

export type RecipeCell = { item: string; kind: TftItemKind };
/** The component x component grid: `cells[r][c]` is the item built from components r and c (symmetric), the rest null. Radiants and emblems are in their own kind; only plain completed items and emblems/artifacts with a recipe are listed. */
export function recipeGrid(set: Pick<TftSet, 'items'> | undefined, kinds: TftItemKind[] = ['item', 'emblem']): { components: string[]; cells: (RecipeCell | null)[][] } {
  const components = (set?.items ?? []).filter((i) => i.kind === 'component').map((i) => i.item);
  const idx = new Map(components.map((c, i) => [c, i]));
  const cells: (RecipeCell | null)[][] = components.map(() => components.map(() => null));
  for (const i of set?.items ?? []) {
    if (!i.recipe || !kinds.includes(i.kind)) continue;
    const a = idx.get(i.recipe[0]);
    const b = idx.get(i.recipe[1]);
    if (a == null || b == null) continue;
    cells[a][b] = cells[b][a] = { item: i.item, kind: i.kind };
  }
  return { components, cells };
}

// ---- comp lists ------------------------------------------------------------------------

export type ListTier = { id: string; name: string; comps: string[] };
export type CompList = { id: string; name: string; tiers: ListTier[]; notes: Record<string, string>; updated: number };

export const DEFAULT_TIERS = ['S', 'A', 'B', 'C', 'D'];
export const LISTS_KEY = 'tft-lists-v1';
export const BOARDS_KEY = 'tft-boards-v1';

let seq = 0;
/** A short id that is unique within this session and very unlikely to repeat across them. */
export const newId = () => `${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function newList(name: string, tierNames: string[] = DEFAULT_TIERS): CompList {
  return { id: newId(), name, tiers: tierNames.map((n) => ({ id: newId(), name: n, comps: [] })), notes: {}, updated: Date.now() };
}

const str = (v: unknown, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');

/** One list from stored or imported data, repaired: bad parts dropped, a comp kept in one tier only. Null when it is no list. */
export function cleanList(v: unknown): CompList | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const tiersIn = Array.isArray(o.tiers) ? o.tiers : [];
  const seen = new Set<string>();
  const tiers: ListTier[] = [];
  for (const t of tiersIn.slice(0, 12)) {
    if (!t || typeof t !== 'object') continue;
    const x = t as Record<string, unknown>;
    const comps: string[] = [];
    for (const c of Array.isArray(x.comps) ? x.comps : []) if (typeof c === 'string' && c.length > 0 && c.length < 200 && !seen.has(c)) (seen.add(c), comps.push(c));
    tiers.push({ id: str(x.id, 24) || newId(), name: str(x.name, 24), comps });
  }
  if (!tiers.length) return null;
  const notes: Record<string, string> = {};
  if (o.notes && typeof o.notes === 'object')
    for (const [k, n] of Object.entries(o.notes as Record<string, unknown>)) if (seen.has(k) && typeof n === 'string' && n.trim()) notes[k] = n.slice(0, 280);
  return { id: str(o.id, 24) || newId(), name: str(o.name) || 'List', tiers, notes, updated: typeof o.updated === 'number' ? o.updated : Date.now() };
}

/** What storage holds, whatever version: `{v:1, lists}` now, a bare array of lists before. Garbage gives no lists. */
export function migrateLists(raw: unknown): CompList[] {
  const arr = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { lists?: unknown }).lists) ? (raw as { lists: unknown[] }).lists : [];
  const out: CompList[] = [];
  for (const l of arr) {
    const c = cleanList(l);
    if (c && !out.some((x) => x.id === c.id)) out.push(c);
  }
  return out;
}

export type SavedBoard = { id: string; name: string; board: Board; saved: number };

/** Saved boards from storage, repaired the same way (units re-validated for position and star). */
export function migrateBoards(raw: unknown): SavedBoard[] {
  const arr = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { boards?: unknown }).boards) ? (raw as { boards: unknown[] }).boards : [];
  const out: SavedBoard[] = [];
  for (const e of arr) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    const b = o.board as Partial<Board> | undefined;
    if (!b || typeof b !== 'object' || !Array.isArray(b.units)) continue;
    const units: BoardUnit[] = [];
    for (const u of b.units as unknown[]) {
      const x = u as Partial<BoardUnit>;
      if (!x || typeof x.unit !== 'string' || !inside(x.row as number, x.col as number) || units.some((y) => y.row === x.row && y.col === x.col)) continue;
      units.push({ unit: x.unit, row: x.row as number, col: x.col as number, star: x.star === 2 || x.star === 3 ? x.star : 1, items: (Array.isArray(x.items) ? x.items : []).filter((i): i is string => typeof i === 'string').slice(0, MAX_ITEMS) });
    }
    const id = str(o.id, 24) || newId();
    if (out.some((s) => s.id === id)) continue;
    out.push({ id, name: str(o.name) || 'Board', board: { set: typeof b.set === 'number' ? b.set : 0, units, augments: (Array.isArray(b.augments) ? b.augments : []).filter((a): a is string => typeof a === 'string').slice(0, MAX_AUGMENTS) }, saved: typeof o.saved === 'number' ? o.saved : Date.now() });
  }
  return out;
}

/** Moves a comp into a tier at an index (removing it from wherever it was); a null tier takes it out of every tier. */
export function moveComp(l: CompList, comp: string, tier: string | null, index = Infinity): CompList {
  const tiers = l.tiers.map((t) => ({ ...t, comps: t.comps.filter((c) => c !== comp) }));
  if (tier == null) {
    const notes = { ...l.notes };
    delete notes[comp];
    return { ...l, tiers, notes, updated: Date.now() };
  }
  const t = tiers.find((x) => x.id === tier);
  if (!t) return l;
  t.comps.splice(Math.min(Math.max(index, 0), t.comps.length), 0, comp);
  return { ...l, tiers, updated: Date.now() };
}

/** `TL1.<base64url>` of `[name, [[tier name, [comp ids]]...], {comp id: note}]`. */
export function encodeList(l: CompList): string {
  return `${LIST_PREFIX}.${b64(JSON.stringify([l.name, l.tiers.map((t) => [t.name, t.comps]), l.notes]))}`;
}

export function decodeList(text: string): { ok: true; list: CompList } | { ok: false; error: 'empty' | 'format' | 'version' } {
  const raw = codeFrom(text);
  if (!raw) return { ok: false, error: 'empty' };
  const dot = raw.indexOf('.');
  if (dot < 0 || !/^TL\d+$/.test(raw.slice(0, dot))) return { ok: false, error: 'format' };
  if (raw.slice(0, dot) !== LIST_PREFIX) return { ok: false, error: 'version' };
  try {
    const body = JSON.parse(unb64(raw.slice(dot + 1)));
    if (!Array.isArray(body) || !Array.isArray(body[1])) return { ok: false, error: 'format' };
    const list = cleanList({ name: body[0], tiers: body[1].map((t: unknown) => (Array.isArray(t) ? { name: t[0], comps: t[1] } : null)), notes: body[2] });
    return list ? { ok: true, list: { ...list, id: newId() } } : { ok: false, error: 'format' };
  } catch {
    return { ok: false, error: 'format' };
  }
}

/** The carry and main trait named inside a comp id (`DA_Kobuko19~DA_GlitterBomb19.5+DA_Choreographer19.4`): enough to show a comp the current data no longer lists. */
export function parseCompId(id: string): { carry: string; trait: string } {
  const [carry, rest = ''] = id.split('~');
  const trait = rest.split('+').map((p) => p.replace(/\.\d+$/, '')).find((p) => p && !p.endsWith('_UniqueTrait')) ?? '';
  return { carry, trait };
}

/** Gold it takes to field the board: each unit's cost times the copies of it (1, 3 or 9 for 1, 2 or 3 stars). */
export const boardGold = (b: Board, costOf: (unit: string) => number) => b.units.reduce((s, u) => s + costOf(u.unit) * 3 ** (u.star - 1), 0);
