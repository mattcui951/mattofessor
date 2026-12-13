// Turns the raw Riot matches (collected by riot-ingest.mjs into the private store) into published
// files of the same shape as the CN ones, one set per Riot region, listed in index.json.
//
//   node riot-build.mjs --store <privateStoreDir> --out <branchTreeDir> [--prev <tftBranchDir>] [--now <iso>]
//
// Runs after build.mjs has written the CN tree into --out (same run): it reads index.json, the
// patch's set.json and the carried-over previous patch from there, adds the Riot files and index
// entries and leaves `sources.cn` alone. The app reads only `sources.cn`, so these stay hidden
// from it until a region picker ships.
//
// Published per region (`kr`, `euw`, `na`, and `riot` = all three): `<patch>/<region>/master.json`
// (a TftTierData, the same fields as CN's) and `<patch>/<region>/master.stats.json`. Every match was
// found through Master+ ladder players, so there is ONE tier file, `master`, with the extra header
// field `bracketBasis`. Boards are exact (one per participant), not estimates. A region with fewer
// than MIN_MATCHES matches is not published.
//
// Which games count: queue 1100, game type "standard", end of game "GameComplete", of the current
// patch's files, not started within 24 h after the patch reached Data Dragon (a patch reaches the
// regions over about a day, so those games may be on the old one), once per match id.
//
// COMP GROUPING (our own definition; Tencent's is not public). Each board (one participant's final
// board) belongs to one comp:
//   carry       = the unit holding the most completed items (items that are not DA_Component_*);
//                 ties: higher cost, then more stars, then unit id.
//   main traits = the board's active (tier_current > 0) non-unique traits (unique: _UniqueTrait or one step) ranked by style desc,
//                 then units in the trait desc, then id; the top 2.
//   breakpoint  = the highest breakpoint of the trait (set.json) not above its units in the trait,
//                 so boards one unit apart share a comp; the trait's own count when set.json lacks it.
//   comp id     = `${carry}~${trait.breakpoint}+...` like CN's id, with count = the breakpoint.
//
// Gaps against the CN files: no positions or transitions (no board layout in the payloads), no
// augments (`augments: []`, the payloads have none), no `change` (null: one patch of data), no
// history file, no `baselinePlace`, and one bracket only (`master`).
//
// Logs are public: counts only, never a puuid, a name or a match id.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { SCHEMA, FLOORS, RANK_SHARE, KEY_UNIT_MIN_SHARE, ci95, components } from './build.mjs';

export const MIN_MATCHES = 50;
export const BRACKET_BASIS = 'found through Master+ ladder players at collection time';
export const TIER = 'master';
/** Raw store region -> published slug and header name. `riot` is all of them together. */
export const REGIONS = {
  kr: { slug: 'kr', name: 'KR' },
  euw1: { slug: 'euw', name: 'EUW' },
  na1: { slug: 'na', name: 'NA' },
};
export const COMBINED = { slug: 'riot', name: 'KR+EUW+NA' };
const PATCH_SETTLE_S = 24 * 3600;
const BUILDS_PER_COMP = 8;
const MAIN_TRAITS = 2;
const UNIT_ITEMS = 8;
const HOLDERS = 5;
const BY_LEVEL = 3;
const TOP_ITEMS = 10;
const TOP_BUILDS = 5;
const TOP_HOLDERS = 5;

const round = (v, d) => (v == null || Number.isNaN(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const isComponent = (id) => id.startsWith('DA_Component_');
/** A unique trait: `_UniqueTrait`, or any trait with a single step (CN's "unique" tone), e.g. Superstar. */
const isUnique = (t) => t.name.endsWith('_UniqueTrait') || t.tier_total <= 1;
const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const acc = () => ({ n: 0, sum: 0, t1: 0, t4: 0 });
const add = (a, place) => {
  a.n++;
  a.sum += place;
  if (place === 1) a.t1++;
  if (place <= 4) a.t4++;
};
const mean = (a) => (a.n ? a.sum / a.n : null);
const getOr = (map, key, make) => {
  let v = map.get(key);
  if (v === undefined) map.set(key, (v = make()));
  return v;
};

// ---- static data (set.json) ------------------------------------------------------------

/** Lookups from the patch's set.json. */
export function setLookups(set) {
  const cost = new Map(set.units.map((u) => [u.unit, u.cost]));
  const unitTraits = new Map(set.units.map((u) => [u.unit, u.traits]));
  const traits = new Map(set.traits.map((t) => [t.trait, t.breakpoints]));
  const items = new Map(set.items.map((i) => [i.item, i]));
  const recipes = new Map(set.items.filter((i) => i.recipe).map((i) => [i.item, i.recipe]));
  const kind = (id) => {
    const k = items.get(id)?.kind;
    if (k) return k;
    if (id.includes('Component')) return 'component';
    if (id.endsWith('Emblem')) return 'emblem';
    if (id.includes('Radiant')) return 'radiant';
    if (id.includes('Artifact')) return 'artifact';
    return 'item';
  };
  /** The highest breakpoint not above `units`; `units` itself when the trait is unknown. */
  const breakpoint = (trait, units) => {
    const bps = traits.get(trait);
    if (!bps) return units;
    return bps.map((b) => b.count).filter((c) => c <= units).at(-1) ?? units;
  };
  const style = (trait, count) => traits.get(trait)?.find((b) => b.count === count)?.style ?? null;
  return { cost, unitTraits, traits, items, recipes, kind, breakpoint, style };
}

// ---- boards ----------------------------------------------------------------------------

/**
 * One participant's board, reduced to what the numbers need. Units are distinct (a second copy of
 * a unit keeps only the better one); `items` are the known completed items on it. `unk` lists ids
 * set.json does not have. Returns null for a board with no units.
 */
export function makeBoard(p, L) {
  const unk = new Set();
  const best = new Map();
  for (const u of p.units || []) {
    const completed = (u.itemNames || []).filter((i) => !isComponent(i));
    const known = completed.filter((i) => L.items.has(i)).sort();
    for (const i of completed) if (!L.items.has(i)) unk.add(i);
    const isKnown = L.cost.has(u.character_id);
    if (!isKnown) unk.add(u.character_id);
    const row = {
      u: u.character_id,
      known: isKnown,
      cost: L.cost.get(u.character_id) ?? (u.rarity ?? 0) + 1,
      stars: u.tier || 1,
      n: completed.length,
      items: known,
    };
    const old = best.get(row.u);
    if (!old || row.stars > old.stars || (row.stars === old.stars && row.n > old.n)) best.set(row.u, row);
  }
  const units = [...best.values()].sort((a, b) => byStr(a.u, b.u));
  if (!units.length) return null;
  // Carry: most completed items, then cost, stars, unit id.
  const rank = (a, b) => b.n - a.n || b.cost - a.cost || b.stars - a.stars || byStr(a.u, b.u);
  const carry = [...units].sort(rank)[0];
  const active = (p.traits || []).filter((t) => t.tier_current > 0 && !isUnique(t));
  const main = [...active]
    .sort((a, b) => b.style - a.style || b.num_units - a.num_units || byStr(a.name, b.name))
    .slice(0, MAIN_TRAITS)
    .map((t) => {
      if (!L.traits.has(t.name)) unk.add(t.name);
      const bp = L.breakpoint(t.name, t.num_units);
      return { id: t.name, count: bp, breakpoint: bp, step: t.tier_current, steps: t.tier_total };
    });
  const traits = active.filter((t) => L.traits.has(t.name)).map((t) => ({ id: t.name, count: L.breakpoint(t.name, t.num_units) }));
  return {
    pl: p.placement,
    lv: p.level,
    units,
    carry,
    assist: units.filter((u) => u !== carry && u.items.length).sort(rank)[0] ?? null,
    main,
    traits,
    unk: unk.size ? [...unk] : null,
    id: `${carry.u}~${main.map((t) => `${t.id}.${t.count}`).join('+')}`,
  };
}

// ---- reading the store -----------------------------------------------------------------

function* rawLines(file) {
  for (const l of zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').split('\n')) {
    if (!l) continue;
    try {
      yield JSON.parse(l);
    } catch {
      /* a torn line: skipped */
    }
  }
}

/**
 * Walks `raw/<patch>/<region>/*.ndjson.gz`, one file at a time, and returns the boards of the games
 * that count per store region, with the reasons games were left out. A raw line is dropped as soon
 * as its boards are made.
 */
export function collectBoards(store, patch, L, { since = 0, log = () => {} } = {}) {
  const skipped = { queue: 0, gameType: 0, result: 0, patchStart: 0, duplicate: 0, malformed: 0, otherSet: 0 };
  const seen = new Set();
  const games = []; // [region, boards, game time, set number]
  const setCount = new Map();
  for (const region of Object.keys(REGIONS)) {
    const dir = path.join(store, 'raw', patch, region);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.ndjson.gz')).sort()) {
      for (const line of rawLines(path.join(dir, f))) {
        const info = line.match?.info;
        const id = line.match?.metadata?.match_id;
        if (!info || !id || !Array.isArray(info.participants) || !info.participants.length) skipped.malformed++;
        else if (info.queue_id !== 1100) skipped.queue++;
        else if (info.tft_game_type !== 'standard') skipped.gameType++;
        else if (info.endOfGameResult != null && info.endOfGameResult !== 'GameComplete') skipped.result++;
        else if (since > 0 && info.game_datetime < (since + PATCH_SETTLE_S) * 1000) skipped.patchStart++;
        else if (seen.has(id)) skipped.duplicate++;
        else {
          seen.add(id);
          const boards = info.participants.map((p) => makeBoard(p, L)).filter(Boolean);
          if (!boards.length) skipped.malformed++;
          else {
            games.push([region, boards, info.game_datetime, info.tft_set_number]);
            setCount.set(info.tft_set_number, (setCount.get(info.tft_set_number) || 0) + 1);
          }
        }
      }
    }
  }
  const set = [...setCount].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const byRegion = {};
  const matches = {};
  let newest = 0;
  for (const [region, boards, time, setNo] of games) {
    if (setNo !== set) {
      skipped.otherSet++;
      continue;
    }
    const list = (byRegion[region] ??= []);
    for (const b of boards) list.push(b);
    matches[region] = (matches[region] || 0) + 1;
    newest = Math.max(newest, time || 0);
  }
  log(`games left out: ${Object.entries(skipped).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  return { byRegion, matches, skipped, set, statDate: newest ? new Date(newest).toISOString().slice(0, 10) : null };
}

// ---- one comp --------------------------------------------------------------------------

function buildComp(id, bs, total, L, floors, rankFloor) {
  const n = bs.length;
  const all = acc();
  const levels = new Map();
  const keyU = new Map(); // unit -> { n, stars, items, acc, itemAcc: Map<item, acc> }
  const holders = new Map(); // item -> Map<unit, acc>
  const buildsBy = new Map(); // carry items -> boards
  const lineups = new Map(); // level -> Map<key, { units, acc }>
  const unknown = new Set();
  for (const b of bs) {
    add(all, b.pl);
    add(getOr(levels, b.lv, acc), b.pl);
    for (const u of b.unk || []) unknown.add(u);
    for (const u of b.units) {
      const k = getOr(keyU, u.u, () => ({ n: 0, stars: [0, 0, 0], items: 0, acc: acc(), itemAcc: new Map() }));
      k.n++;
      k.stars[Math.min(3, Math.max(1, u.stars)) - 1]++;
      k.items += u.items.length;
      add(k.acc, b.pl);
      for (const i of u.items) {
        add(getOr(k.itemAcc, i, acc), b.pl);
        add(getOr(getOr(holders, i, () => new Map()), u.u, acc), b.pl);
      }
    }
    getOr(buildsBy, b.carry.items.join('|'), () => []).push(b);
    const lk = b.units.filter((u) => u.known).map((u) => u.u).join('|');
    add(getOr(getOr(lineups, b.lv, () => new Map()), lk, () => ({ units: lk.split('|'), acc: acc() })).acc, b.pl);
  }

  const keyUnits = [...keyU]
    .filter(([u, k]) => L.cost.has(u) && k.n / n >= KEY_UNIT_MIN_SHARE && k.n >= floors.option)
    .sort((a, b) => b[1].n - a[1].n || byStr(a[0], b[0]))
    .map(([unit, k]) => ({
      unit,
      share: round(k.n / n, 3),
      stars: k.stars.map((s) => round(s / k.n, 3)),
      items: round(k.items / k.n, 2),
      avgPlace: round(mean(k.acc), 2),
      top1: round(k.acc.t1 / k.n, 3),
      top4: round(k.acc.t4 / k.n, 3),
    }));

  const unitItems = keyUnits
    .map((k) => ({
      unit: k.unit,
      items: [...keyU.get(k.unit).itemAcc]
        .filter(([, a]) => a.n >= floors.option)
        .sort((a, b) => b[1].n - a[1].n || byStr(a[0], b[0]))
        .slice(0, UNIT_ITEMS)
        .map(([item, a]) => ({ id: item, boards: a.n, avgPlace: round(mean(a), 2) })),
    }))
    .filter((u) => u.items.length);

  const itemHolders = [...holders]
    .map(([item, m]) => ({
      kind: L.kind(item),
      item,
      holders: [...m]
        .filter(([u, a]) => a.n >= floors.option && L.cost.has(u))
        .sort((a, b) => b[1].n - a[1].n || byStr(a[0], b[0]))
        .slice(0, HOLDERS)
        .map(([unit, a]) => ({ unit, boards: a.n, avgPlace: round(mean(a), 2), top1: round(a.t1 / a.n, 4), top4: round(a.t4 / a.n, 4) })),
    }))
    .filter((e) => e.holders.length)
    .sort((a, b) => b.holders.reduce((s, h) => s + h.boards, 0) - a.holders.reduce((s, h) => s + h.boards, 0) || byStr(a.item, b.item));

  const allBuilds = [...buildsBy.values()].map((list) => {
    const m = list.length;
    const a = acc();
    const count = new Map();
    const assists = new Map(); // unit -> { n, items: Map<item, n> }
    for (const b of list) {
      add(a, b.pl);
      for (const u of b.units) if (u.known) count.set(u.u, (count.get(u.u) || 0) + 1);
      if (b.assist) {
        const e = getOr(assists, b.assist.u, () => ({ n: 0, items: new Map() }));
        e.n++;
        for (const i of b.assist.items) e.items.set(i, (e.items.get(i) || 0) + 1);
      }
    }
    const band = (lo, hi) => [...count].filter(([, c]) => c / m >= lo && c / m < hi).sort((x, y) => y[1] - x[1] || byStr(x[0], y[0])).map(([u]) => u);
    const topAssist = [...assists].sort((x, y) => y[1].n - x[1].n || byStr(x[0], y[0]))[0];
    const assist = topAssist && L.cost.has(topAssist[0])
      ? { unit: topAssist[0], items: [...topAssist[1].items].sort((x, y) => y[1] - x[1] || byStr(x[0], y[0])).slice(0, 3).map(([i]) => i) }
      : null;
    const carryItems = list[0].carry.items;
    return {
      core: band(0.6, 2),
      flex: band(0.25, 0.6),
      minorTraits: [],
      carryItems,
      assist,
      boards: m,
      avgPlace: round(mean(a), 2),
      ci95: ci95(m),
      top1: round(a.t1 / m, 4),
      top4: round(a.t4 / m, 4),
      components: components(carryItems, assist?.items ?? [], L.recipes),
    };
  });
  const builds = allBuilds.filter((v) => v.boards >= floors.build).sort((a, b) => a.avgPlace - b.avgPlace || b.boards - a.boards).slice(0, BUILDS_PER_COMP);

  const byLevel = [...lineups]
    .map(([level, m]) => ({
      level,
      avgPlace: round(mean(levels.get(level)), 2),
      boards: [...m.values()]
        .filter((x) => x.acc.n >= floors.build)
        .sort((a, b) => b.acc.n - a.acc.n || byStr(a.units.join(), b.units.join()))
        .slice(0, BY_LEVEL)
        .map((x) => ({
          units: x.units,
          traits: bs[0].main.map((t) => ({ ...t })),
          boards: x.acc.n,
          avgPlace: round(mean(x.acc), 2),
          top1: round(x.acc.t1 / x.acc.n, 4),
          top4: round(x.acc.t4 / x.acc.n, 4),
        })),
    }))
    .filter((l) => l.boards.length)
    .sort((a, b) => a.level - b.level);

  return {
    id,
    tier: TIER,
    carry: bs[0].carry.u,
    traits: bs[0].main.map((t) => ({ ...t })),
    boards: n,
    playRate: total ? round(n / total, 5) : null,
    avgPlace: round(mean(all), 2),
    ci95: ci95(n),
    top1: round(all.t1 / n, 4),
    top4: round(all.t4 / n, 4),
    levels: [...levels].sort((a, b) => a[0] - b[0]).map(([level, a]) => ({ level, boards: a.n, avgPlace: round(mean(a), 2), share: round(a.n / n, 4) })),
    keyUnits,
    builds,
    hiddenBuilds: allBuilds.length - builds.length,
    augments: [],
    unitItems,
    itemHolders,
    byLevel,
    unknownRows: [...unknown].sort(),
    ranked: n >= rankFloor,
  };
}

// ---- one region ------------------------------------------------------------------------

/** The tier file of a region's boards. */
export function buildTierFile(boards, header, L, floors) {
  const total = boards.length;
  const groups = new Map();
  for (const b of boards) getOr(groups, b.id, () => []).push(b);
  const rankFloor = Math.max(floors.comp, Math.round(RANK_SHARE * total));
  const comps = [];
  let small = 0;
  let unknownIds = 0;
  for (const [id, bs] of groups) {
    if (bs.length < floors.comp) {
      small++;
      continue;
    }
    // A comp whose carry set.json does not know is dropped, as CN drops comps with unknown ids.
    if (!L.cost.has(bs[0].carry.u)) {
      unknownIds++;
      continue;
    }
    comps.push(buildComp(id, bs, total, L, floors, rankFloor));
  }
  comps.sort((a, b) => b.ranked - a.ranked || a.avgPlace - b.avgPlace || b.boards - a.boards || byStr(a.id, b.id));
  const listed = comps.reduce((s, c) => s + c.boards, 0);
  return {
    ...header,
    tier: TIER,
    bracketBasis: BRACKET_BASIS,
    boards: total,
    boardsEstimated: false,
    covered: total ? round(listed / total, 4) : null,
    rankFloor,
    comps,
    hidden: { small, failed: 0, unknownIds, otherPatch: 0 },
  };
}

/** The statistics file of a region, counted exactly from all its boards (not only the listed comps). */
export function buildStatsFile(boards, tierFile, L, floors) {
  const T = boards.length;
  const unknown = new Set();
  const units = new Map(); // unit -> { acc, items: Map<item, acc>, builds: Map<key, {items, acc}>, carried }
  const items = new Map(); // item -> { acc, holders: Map<unit, acc> }
  const traits = new Map(); // trait -> Map<count, acc>
  let unitSlots = 0;
  let itemSlots = 0;
  for (const b of boards) {
    for (const u of b.unk || []) unknown.add(u);
    unitSlots += b.units.length;
    const held = new Set();
    for (const u of b.units) {
      itemSlots += u.items.length;
      if (!u.known) continue;
      const e = getOr(units, u.u, () => ({ acc: acc(), items: new Map(), builds: new Map(), carried: 0 }));
      add(e.acc, b.pl);
      for (const i of u.items) {
        add(getOr(e.items, i, acc), b.pl);
        const it = getOr(items, i, () => ({ acc: acc(), holders: new Map() }));
        if (!held.has(i)) {
          held.add(i);
          add(it.acc, b.pl);
        }
        add(getOr(it.holders, u.u, acc), b.pl);
      }
    }
    const c = units.get(b.carry.u);
    if (c) {
      c.carried++;
      if (b.carry.items.length === 3) add(getOr(c.builds, b.carry.items.join('|'), () => ({ items: b.carry.items, acc: acc() })).acc, b.pl);
    }
    for (const t of b.traits) add(getOr(getOr(traits, t.id, () => new Map()), t.count, acc), b.pl);
  }
  const rank = (n) => n >= floors.build;
  const sorted = (a, b) => b.ranked - a.ranked || b.boards - a.boards;

  const unitRows = [...units]
    .map(([unit, e]) => ({
      unit,
      cost: L.cost.get(unit),
      avgPlace: round(mean(e.acc), 2),
      top1: round(e.acc.t1 / e.acc.n, 4),
      top4: round(e.acc.t4 / e.acc.n, 4),
      playRate: round(e.acc.n / T, 6),
      boards: e.acc.n,
      change: null,
      ranked: rank(e.acc.n),
      traits: L.unitTraits.get(unit) ?? [],
      items: [...e.items]
        .filter(([, a]) => a.n >= floors.option)
        .sort((x, y) => y[1].n - x[1].n || byStr(x[0], y[0]))
        .slice(0, TOP_ITEMS)
        .map(([item, a]) => ({ item, share: round(a.n / e.acc.n, 4), avgPlace: round(mean(a), 2), n: a.n })),
      builds: [...e.builds.values()]
        .filter((r) => r.acc.n >= floors.option)
        .sort((x, y) => y.acc.n - x.acc.n || byStr(x.items.join(), y.items.join()))
        .slice(0, TOP_BUILDS)
        .map((r) => ({ items: r.items, share: round(r.acc.n / e.carried, 4), avgPlace: round(mean(r.acc), 2), n: r.acc.n })),
    }))
    .sort((a, b) => a.cost - b.cost || sorted(a, b) || a.avgPlace - b.avgPlace || byStr(a.unit, b.unit));

  const itemRows = [...items]
    .map(([item, e]) => {
      const hs = [...e.holders].sort((x, y) => y[1].n - x[1].n || byStr(x[0], y[0]));
      const heldTotal = hs.reduce((s, [, a]) => s + a.n, 0);
      return {
        item,
        kind: L.kind(item),
        avgPlace: round(mean(e.acc), 2),
        top1: round(e.acc.t1 / e.acc.n, 4),
        top4: round(e.acc.t4 / e.acc.n, 4),
        playRate: round(e.acc.n / T, 6),
        boards: e.acc.n,
        change: null,
        ranked: rank(e.acc.n),
        topHolders: hs.slice(0, 3).map(([u]) => u),
        holders: hs
          .filter(([, a]) => a.n >= floors.option)
          .slice(0, TOP_HOLDERS)
          .map(([unit, a]) => ({ unit, share: round(a.n / heldTotal, 4), avgPlace: round(mean(a), 2), n: a.n })),
      };
    })
    .sort((a, b) => sorted(a, b) || a.avgPlace - b.avgPlace || byStr(a.item, b.item));

  const traitRows = [...traits]
    .map(([trait, m]) => ({
      trait,
      levels: [...m]
        .sort((a, b) => a[0] - b[0])
        .map(([count, a]) => ({
          count,
          style: L.style(trait, count),
          avgPlace: round(mean(a), 2),
          top1: round(a.t1 / a.n, 4),
          top4: round(a.t4 / a.n, 4),
          playRate: round(a.n / T, 5),
          boards: a.n,
          ranked: rank(a.n),
        })),
    }))
    .sort((a, b) => byStr(a.trait, b.trait));

  const { comps, rankFloor, hidden, ...head } = tierFile;
  void comps;
  void rankFloor;
  void hidden;
  return {
    ...head,
    // Measured, not estimated: unit slots and known completed items per final board.
    estimates: { unitsPerBoard: round(unitSlots / T, 2), itemsPerBoard: round(itemSlots / T, 2) },
    // Every rate is a share of the region's boards (exact counts). Unlike CN, units.playRate is the
    // share of boards that field the unit (not of all unit appearances), items.playRate the share of
    // boards that hold the item at least once.
    rateKinds: {
      'units.playRate': 'boards',
      'items.playRate': 'boards',
      'traits.playRate': 'boards',
      'units.items.share': 'unit-boards',
      'units.builds.share': 'carry-boards',
      'items.holders.share': 'holdings',
    },
    missing: ['augments'],
    hidden: { unknownIds: unknown.size },
    units: unitRows,
    items: itemRows,
    traits: traitRows,
    augments: [],
  };
}

// ---- the run ---------------------------------------------------------------------------

const readJson = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);
const content = (file) => JSON.stringify({ ...file, fetchedAt: null });
const SLUGS = [...Object.values(REGIONS).map((r) => r.slug), COMBINED.slug];

/**
 * Builds the Riot files into `out` (which already holds the CN tree) and updates its index.json.
 * `floors` and `minMatches` are for tests. Returns { changed, report }.
 */
export function buildRiot({ store, out, prev = null, now = new Date().toISOString(), floors = FLOORS, minMatches = MIN_MATCHES, log = () => {} }) {
  const indexPath = path.join(out, 'index.json');
  const index = readJson(indexPath);
  if (!index?.current) {
    log('no index.json with a current patch in the output: nothing to do');
    return { changed: false, report: { skipped: 'no index', regions: {} } };
  }
  const patch = index.current;
  const entry = index.patches.find((p) => p.patch === patch);
  const prevIndex = prev ? readJson(path.join(prev, 'index.json')) : null;

  // Riot entries the branch already has stay when their files are in the output (build.mjs carries
  // the previous patch's folder over, but writes its index entry with `cn` only).
  const carried = [];
  const carry = (patchName, slug) => {
    const from = prevIndex?.patches?.find((p) => p.patch === patchName)?.sources?.[slug];
    const target = index.patches.find((p) => p.patch === patchName);
    if (!from || !target || target.sources[slug]) return;
    const files = Object.values(from.tiers || {}).flatMap((t) => [t.file, t.stats?.file]).filter(Boolean);
    if (files.length && files.every((f) => fs.existsSync(path.join(out, f)))) {
      target.sources[slug] = from;
      carried.push(`${patchName}/${slug}`);
    }
  };
  const carryOld = () => {
    for (const p of index.patches) if (p.patch !== patch) for (const slug of SLUGS) carry(p.patch, slug);
  };
  const fail = (why) => {
    log(why);
    // Nothing new: the current patch's earlier Riot files (if any) stay as they were.
    for (const slug of SLUGS) {
      const old = prev && path.join(prev, patch, slug);
      if (old && fs.existsSync(old) && !fs.existsSync(path.join(out, patch, slug))) fs.cpSync(old, path.join(out, patch, slug), { recursive: true });
      carry(patch, slug);
    }
    carryOld();
    fs.writeFileSync(indexPath, JSON.stringify(index, null, 1) + '\n');
    return { changed: false, report: { skipped: why, regions: {}, carried } };
  };

  const set = readJson(path.join(out, patch, 'set.json'));
  if (!set) return fail(`no ${patch}/set.json in the output: not building Riot files`);
  if (!fs.existsSync(path.join(store, 'raw', patch))) return fail(`the store has no raw data for patch ${patch}`);

  const patches = readJson(path.join(store, 'state', 'patches.json')) || [];
  const since = patches.find((p) => p.patch === patch)?.since ?? 0;
  const L = setLookups(set);
  const got = collectBoards(store, patch, L, { since, log });
  const report = { patch, skipped: got.skipped, regions: {} };
  if (!Object.keys(got.byRegion).length) return fail(`no usable games for patch ${patch}`);

  const header = (name) => ({
    schema: SCHEMA,
    source: 'riot',
    region: name,
    queue: 1100,
    set: got.set,
    patch,
    ddVersion: entry.ddVersion ?? set.ddVersion,
    window: 'patch',
    statDate: got.statDate,
    fetchedAt: now,
    floors,
  });

  const written = []; // [relative path, file]
  const put = (rel, file) => {
    fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    fs.writeFileSync(path.join(out, rel), JSON.stringify(file) + '\n');
    written.push([rel, file]);
  };
  const sources = {};
  const jobs = Object.entries(REGIONS).filter(([k]) => got.matches[k] >= minMatches).map(([k, r]) => ({ ...r, boards: got.byRegion[k], matches: got.matches[k] }));
  for (const [k, n] of Object.entries(got.matches)) if (n < minMatches) log(`${REGIONS[k].slug}: only ${n} matches, not published`);
  if (!jobs.length) return fail(`no region has ${minMatches} matches yet`);
  jobs.push({ ...COMBINED, boards: jobs.flatMap((j) => j.boards), matches: jobs.reduce((s, j) => s + j.matches, 0) });

  for (const j of jobs) {
    const h = header(j.name);
    const tier = buildTierFile(j.boards, h, L, floors);
    const stats = buildStatsFile(j.boards, tier, L, floors);
    const rel = `${patch}/${j.slug}/${TIER}.json`;
    const srel = `${patch}/${j.slug}/${TIER}.stats.json`;
    put(rel, tier);
    put(srel, stats);
    const ranked = tier.comps.filter((c) => c.ranked).length;
    sources[j.slug] = {
      source: 'riot',
      statDate: got.statDate,
      fetchedAt: now,
      matches: j.matches,
      bracketBasis: BRACKET_BASIS,
      tiers: {
        [TIER]: {
          file: rel,
          boards: tier.boards,
          comps: tier.comps.length,
          ranked,
          rankFloor: tier.rankFloor,
          stats: { file: srel, units: stats.units.length, items: stats.items.length, traits: stats.traits.length, augments: stats.augments.length },
        },
      },
    };
    report.regions[j.slug] = { matches: j.matches, boards: tier.boards, comps: tier.comps.length, ranked, small: tier.hidden.small, unknownIds: tier.hidden.unknownIds };
    log(`${j.slug}: ${j.matches} matches, ${tier.boards} boards, ${tier.comps.length} comps (${ranked} ranked, ${tier.hidden.small} under the floor)`);
  }

  Object.assign(entry.sources, sources);
  carryOld();
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 1) + '\n');

  // Changed: a file differs from the branch's copy (fetchedAt aside), or one the branch had is gone.
  const had = SLUGS.flatMap((s) => {
    const d = prev && path.join(prev, patch, s);
    return d && fs.existsSync(d) ? fs.readdirSync(d).map((n) => `${patch}/${s}/${n}`) : [];
  });
  const rels = new Set(written.map(([r]) => r));
  const same = written.every(([rel, f]) => {
    const old = prev ? readJson(path.join(prev, rel)) : null;
    return old && content(old) === content(f);
  }) && had.every((r) => rels.has(r));
  report.carried = carried;
  return { changed: !same, report };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
}

function main() {
  const store = arg('--store');
  const out = arg('--out');
  if (!store || !out) throw new Error('usage: node riot-build.mjs --store <dir> --out <dir> [--prev <dir>] [--now <iso>]');
  const now = arg('--now') ? new Date(arg('--now')).toISOString() : new Date().toISOString();
  const { changed, report } = buildRiot({ store, out, prev: arg('--prev'), now, log: console.log });
  for (const slug of Object.keys(report.regions)) {
    const size = (n) => fs.statSync(path.join(out, report.patch, slug, n)).size;
    console.log(`${slug}: ${size(`${TIER}.json`)} bytes, stats ${size(`${TIER}.stats.json`)}`);
  }
  console.log(`riot_changed=${changed}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `riot_changed=${changed}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
}
