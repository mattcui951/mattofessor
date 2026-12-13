// The statistics beyond comps: units, items, traits, augments (`<patch>/cn/<tier>.stats.json`),
// the set's static data (`<patch>/set.json`) and the daily history (`history/cn/<tier>.json`).
// build.mjs calls these with what cn.mjs collected; nothing here talks to Tencent except
// `collectRankings`.
//
// What Tencent's answers really are (checked 2026-12-13 against the live API, patch 16.24):
//
// `tft_hero_ranking` (units) and `tft_equip_ranking` (items), window `v` (patch): one row per
// unit or item with one entry per recent patch (`cycle`, newest first), rates only, no counts.
// - `use_rate` adds up to 1.000001 over all units of all costs (and 1.0000 over all items), so it
//   is the share of all unit (item) appearances on final boards, NOT the share of boards that have
//   the unit. Against the listed comps (38.9% of the boards) a unit's boards divided by
//   playRate * tierBoards come out at 2.9 (median of 94 units), i.e. a unit sits in about 7.5
//   boards per 38.9% of boards, where a board lists 8.9 distinct units: so `boards` below is
//   playRate * tierBoards * 8.9 (the tier's mean lineup size), an estimate marked as one.
//   For items there is no way to calibrate (comps hold only the top 5 items of 2-3 units), so a
//   rough constant of 6 completed items per board is used. It only decides the sample floor.
// - `top_1_rate` / `top_4_rate` / `avg_rank` are the unit's own numbers (units hold 1-8 places
//   by their board's place, mean of 94 units 3.7 / top 4 0.67), consistent with the comp files'
//   per-unit rows, so they are published as top1 / top4 / avgPlace.
// - `period` is empty; the live patch is the row whose `cycle` is the patch ("16.24"). Costs 1-5
//   are the normal units; cost 7 (4 units this set) are the set's special units; 6 and 8-10 are
//   empty now (6 has only Set 13 rows). Old sets' ids have no live row and are skipped.
// - Window `d` (day) returns one row per day (cycle `20261212`, newest first, 10 days) for units
//   and only 1 day for items. A `d` answer's patch window `v` is the mean of the newest 3 days
//   (rmse 0.006 in avg place over all units against 0.038 for 1 day, 0.031 for 4): that is how a
//   backfilled day is told apart from the previous patch's days (`fitPatchDays`).
//
// `tft_trait_strength_trend` is not a per-breakpoint trait table: it holds 50 rows, each a
// COMBINATION of traits ("10518:6+10536:5") that 17 traits take part in, with five unlabelled
// snapshots (avg place to one decimal, the fifth always 0). It cannot give "Bodyguard at 4", so
// traits come from the comps' main traits instead (below) and that answer is not requested.
//
// `tft_lineup_group_list` with window `d`: `dtstatdate` and `period` are one day AHEAD of the data
// (20261213 when the unit rows and every detail answer say 20261212; 1/3 of the 3-day patch
// boards, 4.35M against 11.7M). Date parameters (`dtstatdate`, `date`, `stat_date`) are ignored,
// so comps cannot be backfilled: history starts with the first run for comps, units backfill 10 days.
//
// No Tencent alias exists for Set 19's "collab variations" (the aliases in tftdatalib are the
// ones in cn.mjs plus `tft_main_trait_lineup`, `tft_lineup_key_chess_equip`,
// `tft_key_equip_recommend_chess`, none per-trait or per-mechanic).

import * as cn from './cn.mjs';

export const SCHEMA = 1;

/** Costs asked for. 1-5 must answer; the rest answer empty when no unit has that cost. */
export const COSTS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
export const REQUIRED_COSTS = [1, 2, 3, 4, 5];

/** Completed items on a final board, for estimating item counts (see the notes above). */
export const ITEMS_PER_BOARD = 6;

export const HISTORY_DAYS = 90;
const TOP_ITEMS = 10;
const TOP_BUILDS = 5;
const TOP_HOLDERS = 5;

/** Tencent's trait colour numbers (`job_color_list` "2:1,4:2,6:3" is count:style). */
export const STYLE = { 1: 'bronze', 2: 'silver', 3: 'gold', 4: 'prismatic', 5: 'unique' };
/** Augment tiers by the hex file's `type`. */
export const AUGMENT_TIER = { 1: 'silver', 2: 'gold', 3: 'prismatic' };
/** Item kinds by the static equip `type`. */
const ITEM_TYPE = { 1: 'component', 2: 'item', 3: 'radiant', 4: 'unique', 5: 'emblem', 6: 'artifact', 9: 'support' };

const num = (v) => (v === '' || v == null || Number.isNaN(+v) ? null : +v);
const round = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
const dateOf = (yyyymmdd) => (/^\d{8}$/.test(yyyymmdd || '') ? `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6)}` : null);
const compact = (iso) => iso.replaceAll('-', '');
const nextDay = (yyyymmdd) => {
  const d = new Date(Date.UTC(+yyyymmdd.slice(0, 4), +yyyymmdd.slice(4, 6) - 1, +yyyymmdd.slice(6)));
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replaceAll('-', '');
};
const byPatchDesc = (a, b) => {
  const [a1, a2] = a.split('.').map(Number);
  const [b1, b2] = b.split('.').map(Number);
  return b1 - a1 || b2 - a2;
};

export async function pool(items, n, fn) {
  const queue = [...items.entries()];
  await Promise.all(Array.from({ length: n }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await fn(next[1], next[0]);
  }));
}

// ---- collecting ------------------------------------------------------------------------

const attempt = async (fn) => {
  try {
    return await fn();
  } catch (e) {
    return { error: String(e?.message || e) };
  }
};

/**
 * What the rankings of one rank tier hold: units by cost (patch window), the same by day (only
 * for costs that have units this patch), items, and the comp list of the latest day (for the day's
 * board count and the comps' history). A failed call is kept as `{ error }`.
 */
export async function collectRankings(client, tier, patch) {
  const units = {};
  await pool(COSTS, 4, async (cost) => {
    units[cost] = await attempt(() => client.units({ tier, cost }));
  });
  const live = COSTS.filter((c) => (units[c]?.details || []).some((d) => (d.list || []).some((l) => l.cycle === patch)));
  const unitDays = {};
  const [items, compsDay] = await Promise.all([
    attempt(() => client.items({ tier })),
    attempt(() => client.comps({ tier, window: cn.WINDOWS.day })),
    pool(live, 4, async (cost) => {
      unitDays[cost] = await attempt(() => client.units({ tier, cost, window: cn.WINDOWS.day }));
    }),
  ]);
  return { units, unitDays, items, compsDay };
}

// ---- lookups from the static data ------------------------------------------------------

/** What the builders below need from Tencent's static files and Data Dragon's ids. */
export function staticLookups(st, dd) {
  const ddSets = { champs: new Set(dd.champs), traits: new Set(dd.traits), items: new Set(dd.items), augments: new Set(dd.augments) };
  const chess = new Map(st.chess.data.filter((c) => c.hero_EN_name).map((c) => [c.hero_EN_name, c]));
  const traitRows = [...st.race.data, ...st.job.data];
  const colors = new Map(
    traitRows.map((t) => [
      t.characterid,
      new Map(
        String(t.race_color_list || t.job_color_list || '')
          .split(',')
          .filter(Boolean)
          .map((p) => p.split(':').map(Number)),
      ),
    ]),
  );
  const equip = new Map(st.equip.data.map((e) => [e.englishName, e]));
  const hex = new Map();
  for (const h of Object.values(st.hex?.data || {})) if (h.augments && String(h.isShow) === '1' && !hex.has(h.augments)) hex.set(h.augments, h);

  const itemKind = (id) => {
    const e = equip.get(id);
    if (e) return e.type === '2' && id.endsWith('_Emblem') ? 'emblem' : ITEM_TYPE[e.type] || 'other';
    if (id.includes('Component')) return 'component';
    if (id.endsWith('Emblem')) return 'emblem';
    if (id.includes('Radiant')) return 'radiant';
    if (id.includes('Artifact')) return 'artifact';
    return 'item';
  };
  return {
    ddSets,
    chess,
    traitRows,
    equip,
    hex,
    itemKind,
    unitTraits: (id) => String((chess.get(id)?.raceIds || '') + ',' + (chess.get(id)?.jobIds || ''))
      .split(',')
      .filter((t) => t && ddSets.traits.has(t)),
    traitStyle: (trait, count) => STYLE[colors.get(trait)?.get(count)] ?? null,
    traitBreakpoints: (trait) => [...(colors.get(trait) || [])].sort((a, b) => a[0] - b[0]).map(([count, style]) => ({ count, style: STYLE[style] ?? null })),
    augmentTier: (id) => AUGMENT_TIER[hex.get(id)?.type] ?? null,
  };
}

// ---- set.json --------------------------------------------------------------------------

/** Static set data for the Team Builder and tables: units, traits, items (with recipes), augments. */
export function buildSet(st, dd, recipes, header) {
  const S = staticLookups(st, dd);
  const unknown = { units: 0, traits: 0, items: [], augments: 0 };
  const units = [...S.chess.values()]
    .filter((c) => S.ddSets.champs.has(c.hero_EN_name))
    .map((c) => ({ unit: c.hero_EN_name, cost: +c.price, traits: S.unitTraits(c.hero_EN_name) }))
    .sort((a, b) => a.cost - b.cost || a.unit.localeCompare(b.unit));
  const traits = S.traitRows
    .filter((t) => S.ddSets.traits.has(t.characterid))
    .map((t) => ({ trait: t.characterid, breakpoints: S.traitBreakpoints(t.characterid) }))
    .sort((a, b) => a.trait.localeCompare(b.trait));
  const items = [];
  for (const id of dd.items) {
    if (!S.equip.has(id)) {
      unknown.items.push(id);
      continue;
    }
    const recipe = recipes.get(id);
    items.push({ item: id, kind: S.itemKind(id), ...(recipe && { recipe }) });
  }
  items.sort((a, b) => a.item.localeCompare(b.item));
  const augments = [...S.hex.keys()]
    .filter((id) => S.ddSets.augments.has(id))
    .sort()
    .map((id) => ({ augment: id, tier: S.augmentTier(id) }));
  const file = {
    schema: SCHEMA,
    source: 'tencent',
    region: header.region,
    set: header.set,
    patch: header.patch,
    ddVersion: header.ddVersion,
    staticTime: st.time ?? null,
    fetchedAt: header.fetchedAt,
    units,
    traits,
    items,
    augments,
  };
  return { file, report: { units: units.length, traits: traits.length, items: items.length, augments: augments.length, unknownItems: unknown.items } };
}

// ---- stats ------------------------------------------------------------------------------

class Missing extends Error {}

/** The live row of a ranking entry and the newest older one (for `change`). */
function liveRows(list, patch, cycleOf) {
  const rows = (list || []).filter((l) => cycleOf(l)).sort((a, b) => byPatchDesc(cycleOf(b), cycleOf(a)) * -1);
  const live = rows.find((l) => cycleOf(l) === patch);
  const prev = rows.find((l) => cycleOf(l) !== patch && byPatchDesc(cycleOf(l), patch) > 0);
  return { live, prev };
}

/** Weighted mean over (weight, value) pairs, ignoring null values. */
function wmean(pairs) {
  let w = 0;
  let s = 0;
  for (const [weight, v] of pairs) {
    if (v == null || !weight) continue;
    w += weight;
    s += weight * v;
  }
  return w ? s / w : null;
}

/** Roll-ups of the tier file's comps: what the ranking answers do not say. */
function rollups(comps, S, floors) {
  const unitItems = new Map(); // unit -> { denom, items: Map<item, {n, pairs}> }
  const builds = new Map(); // unit -> { denom, builds: Map<key, {items, n, pairs}> }
  const holders = new Map(); // item -> { total, holders: Map<unit, {n, pairs}> }
  const traits = new Map(); // `${trait}|${count}` -> { trait, count, n, avg, top1, top4 }
  const augments = new Map(); // id -> { n, avg: [], pick: [[], [], []] }
  let listed = 0;
  for (const c of comps) {
    listed += c.boards;
    for (const u of c.unitItems) {
      const share = c.keyUnits.find((k) => k.unit === u.unit)?.share ?? 1;
      const e = unitItems.get(u.unit) ?? { denom: 0, items: new Map() };
      e.denom += c.boards * share;
      for (const i of u.items) {
        const r = e.items.get(i.id) ?? { n: 0, pairs: [] };
        r.n += i.boards;
        r.pairs.push([i.boards, i.avgPlace]);
        e.items.set(i.id, r);
      }
      unitItems.set(u.unit, e);
    }
    // Builds are the carry's three items (the assist unit's are not rolled up).
    const b = builds.get(c.carry) ?? { denom: 0, builds: new Map() };
    b.denom += c.boards;
    for (const v of c.builds) {
      if (v.carryItems.length !== 3) continue;
      const items = [...v.carryItems].sort();
      const key = items.join('|');
      const r = b.builds.get(key) ?? { items, n: 0, pairs: [] };
      r.n += v.boards;
      r.pairs.push([v.boards, v.avgPlace]);
      b.builds.set(key, r);
    }
    builds.set(c.carry, b);
    for (const e of c.itemHolders) {
      const h = holders.get(e.item) ?? { total: 0, holders: new Map() };
      for (const x of e.holders) {
        h.total += x.boards;
        const r = h.holders.get(x.unit) ?? { n: 0, pairs: [] };
        r.n += x.boards;
        r.pairs.push([x.boards, x.avgPlace]);
        h.holders.set(x.unit, r);
      }
      holders.set(e.item, h);
    }
    for (const t of c.traits) {
      if (t.breakpoint == null) continue;
      const k = `${t.id}|${t.breakpoint}`;
      const r = traits.get(k) ?? { trait: t.id, count: t.breakpoint, n: 0, avg: [], top1: [], top4: [] };
      r.n += c.boards;
      r.avg.push([c.boards, c.avgPlace]);
      r.top1.push([c.boards, c.top1]);
      r.top4.push([c.boards, c.top4]);
      traits.set(k, r);
    }
    for (const a of c.augments) {
      const r = augments.get(a.id) ?? { n: 0, avg: [], pick: [[], [], []] };
      r.n += a.boards;
      r.avg.push([a.boards, a.avgPlace]);
      a.byPick.forEach((v, i) => r.pick[i].push([a.boards, v > 0 ? v : null])); // 0 = the pick slot was not used
      augments.set(a.id, r);
    }
  }
  return { unitItems, builds, holders, traits, augments, listed };
}

/**
 * The stats file of one tier. `tierFile` is the tier's comp file (its boards, its comps).
 * Returns { file, report } or null when the tier has no rankings (an old raw file).
 */
export function buildTierStats(rk, tierFile, st, dd, header, { floors, maxDropped }) {
  if (!rk) return null;
  const S = staticLookups(st, dd);
  const patch = header.patch;
  const tier = tierFile.tier;
  const T = tierFile.boards;
  const unknown = new Set();
  const missing = [];
  const roll = rollups(tierFile.comps, S, floors);

  // The run fails when a required ranking failed (as when too many comps fail): a half-filled
  // statistics file would read as the whole truth.
  const required = [...REQUIRED_COSTS.map((c) => rk.units[c]), rk.items];
  const failed = required.filter((a) => !a || a.error);
  if (failed.length / required.length > maxDropped) {
    throw new Missing(`${tier}: ${failed.length} of ${required.length} rankings failed: ${[...new Set(failed.map((f) => f?.error || 'missing'))].slice(0, 3).join('; ')}`);
  }
  for (const c of COSTS) if (rk.units[c]?.error) missing.push(`units:${c}`);
  if (rk.items?.error) missing.push('items');

  // Mean lineup size of the tier's listed boards: the unit count per board.
  const sizes = tierFile.comps.flatMap((c) => c.builds.map((b) => [b.boards, new Set([...b.core, ...b.flex]).size]));
  const slots = round(wmean(sizes) ?? 9, 2);

  const rank = (boards) => boards != null && boards >= floors.build;
  const est = (rate, per) => (T && rate != null ? Math.round(rate * T * per) : null);
  const sorted = (a, b) => b.ranked - a.ranked || b.boards - a.boards;

  // Units.
  const units = [];
  let statDate = null;
  for (const cost of COSTS) {
    const a = rk.units[cost];
    if (!a || a.error) continue;
    statDate ??= dateOf(a.dtstatdate);
    for (const d of a.details || []) {
      const { live, prev } = liveRows(d.list, patch, (l) => l.cycle);
      if (!live) continue;
      if (!S.ddSets.champs.has(d.hero_id)) {
        unknown.add(`unit ${d.hero_id}`);
        continue;
      }
      const use = num(live.use_rate);
      const boards = est(use, slots);
      const items = [...(roll.unitItems.get(d.hero_id)?.items || [])]
        .filter(([, r]) => r.n >= floors.option)
        .sort((x, y) => y[1].n - x[1].n)
        .slice(0, TOP_ITEMS)
        .map(([item, r]) => ({ item, share: round(r.n / roll.unitItems.get(d.hero_id).denom, 4), avgPlace: round(wmean(r.pairs), 2), n: r.n }));
      const b = roll.builds.get(d.hero_id);
      const buildRows = [...(b?.builds || [])]
        .filter(([, r]) => r.n >= floors.option)
        .sort((x, y) => y[1].n - x[1].n)
        .slice(0, TOP_BUILDS)
        .map(([, r]) => ({ items: r.items, share: round(r.n / b.denom, 4), avgPlace: round(wmean(r.pairs), 2), n: r.n }));
      units.push({
        unit: d.hero_id,
        cost,
        avgPlace: round(num(live.avg_rank), 2),
        top1: round(num(live.top_1_rate), 4),
        top4: round(num(live.top_4_rate), 4),
        playRate: round(use, 6),
        boards,
        change: prev ? round(num(live.avg_rank) - num(prev.avg_rank), 2) : null,
        ranked: rank(boards),
        traits: S.unitTraits(d.hero_id),
        items,
        builds: buildRows,
      });
    }
  }
  units.sort((a, b) => a.cost - b.cost || sorted(a, b) || a.avgPlace - b.avgPlace);

  // Items.
  const items = [];
  if (rk.items && !rk.items.error) {
    statDate ??= dateOf(rk.items.dtstatdate);
    for (const d of rk.items.details || []) {
      const { live, prev } = liveRows(d.list, patch, (l) => l.data?.cycle);
      if (!live) continue;
      if (!S.ddSets.items.has(d.equip_id)) {
        unknown.add(`item ${d.equip_id}`);
        continue;
      }
      const use = num(live.data.use_rate);
      const boards = est(use, ITEMS_PER_BOARD);
      const h = roll.holders.get(d.equip_id);
      items.push({
        item: d.equip_id,
        kind: S.itemKind(d.equip_id),
        avgPlace: round(num(live.data.avg_rank), 2),
        top1: round(num(live.data.top_1_rate), 4),
        top4: round(num(live.data.top_4_rate), 4),
        playRate: round(use, 6),
        boards,
        change: prev ? round(num(live.data.avg_rank) - num(prev.data.avg_rank), 2) : null,
        ranked: rank(boards),
        // Tencent's three most common holders over all boards (no numbers), then the numbers the listed comps give.
        topHolders: (live.hero_list || []).map((x) => x.hero_id2).filter((u) => S.ddSets.champs.has(u)),
        holders: [...(h?.holders || [])]
          .filter(([, r]) => r.n >= floors.option)
          .sort((x, y) => y[1].n - x[1].n)
          .slice(0, TOP_HOLDERS)
          .map(([unit, r]) => ({ unit, share: round(r.n / h.total, 4), avgPlace: round(wmean(r.pairs), 2), n: r.n })),
      });
    }
  }
  items.sort((a, b) => sorted(a, b) || a.avgPlace - b.avgPlace);

  // Traits: the comps' main traits at the breakpoint they reach (the trend answer is no trait table).
  const byTrait = new Map();
  for (const r of roll.traits.values()) {
    const row = {
      count: r.count,
      style: S.traitStyle(r.trait, r.count),
      avgPlace: round(wmean(r.avg), 2),
      top1: round(wmean(r.top1), 4),
      top4: round(wmean(r.top4), 4),
      playRate: T ? round(r.n / T, 5) : null,
      boards: r.n,
      ranked: rank(r.n),
    };
    if (!byTrait.has(r.trait)) byTrait.set(r.trait, []);
    byTrait.get(r.trait).push(row);
  }
  const traits = [...byTrait]
    .map(([trait, levels]) => ({ trait, levels: levels.sort((a, b) => a.count - b.count) }))
    .sort((a, b) => a.trait.localeCompare(b.trait));

  // Augments: average place and pick rate only, never top 1 / top 4 (Riot's policy for augments).
  const augments = [...roll.augments]
    .map(([id, r]) => ({
      augment: id,
      tier: S.augmentTier(id),
      byPick: r.pick
        .map((pairs, i) => ({ pick: i + 1, avgPlace: round(wmean(pairs), 2), n: pairs.filter(([, v]) => v != null).reduce((n, [w]) => n + w, 0) }))
        .filter((p) => p.avgPlace != null),
      avgPlace: round(wmean(r.avg), 2),
      share: roll.listed ? round(r.n / roll.listed, 5) : null,
      n: r.n,
      ranked: rank(r.n),
    }))
    .sort((a, b) => b.ranked - a.ranked || a.avgPlace - b.avgPlace || b.n - a.n);

  // A tier Tencent has no rankings for (below gold answers empty) still gets the comp roll-ups.
  if (!units.length && !items.length) missing.push('rankings');
  const file = {
    ...header,
    tier,
    statDate: statDate ?? header.statDate,
    boards: T,
    boardsEstimated: true,
    estimates: { unitsPerBoard: slots, itemsPerBoard: ITEMS_PER_BOARD },
    // What a rate means, where it is not the usual one. appearances: share of all unit (item)
    // slots on final boards (adds up to 1 over all units), boards: share of all the tier's boards,
    // listed-boards: share of the boards of the comps Tencent lists (units, items, traits and
    // augments rolled up from them).
    rateKinds: {
      'units.playRate': 'appearances',
      'items.playRate': 'appearances',
      'traits.playRate': 'boards',
      'augments.share': 'listed-boards',
      'units.items.share': 'unit-boards',
      'units.builds.share': 'carry-boards',
      'items.holders.share': 'holdings',
    },
    covered: tierFile.covered,
    missing,
    hidden: { unknownIds: unknown.size },
    units,
    items,
    traits,
    augments,
  };
  return { file, report: { units: units.length, items: items.length, traits: traits.length, augments: augments.length, missing, unknown: [...unknown] } };
}

// ---- history ----------------------------------------------------------------------------

/**
 * How many of the newest days belong to the live patch: the patch window's average place of each
 * unit is the mean of those days, so the count with the smallest error is it. Null when the
 * answers do not say (too few days, or no count fits).
 */
export function fitPatchDays(rk, patch) {
  const v = new Map();
  const d = new Map();
  for (const c of COSTS) {
    for (const x of rk.units[c]?.details || []) v.set(x.hero_id, x.list);
    for (const x of rk.unitDays[c]?.details || []) d.set(x.hero_id, x.list);
  }
  const days = Math.max(0, ...[...d.values()].map((l) => l.length));
  let best = null;
  for (let k = 1; k <= days; k++) {
    let e = 0;
    let n = 0;
    for (const [id, vl] of v) {
      const cur = vl.find((l) => l.cycle === patch);
      const dl = d.get(id);
      if (!cur || !dl || dl.length < k || num(cur.avg_rank) == null) continue;
      const m = dl.slice(0, k).reduce((s, l) => s + +l.avg_rank, 0) / k;
      e += (m - +cur.avg_rank) ** 2;
      n++;
    }
    if (n < 5) continue;
    const rmse = Math.sqrt(e / n);
    if (!best || rmse < best.rmse) best = { k, rmse };
  }
  return best && best.rmse <= 0.15 ? best.k : null;
}

/**
 * The days a run learns about one tier: every day of the unit rankings (newest first in Tencent's
 * answer, 10 days) with the units' [avgPlace, playRate, boards], and for the newest day the
 * comps' [avgPlace, playRate, boards] from the day's comp list. `patchStart` is the first day
 * (YYYYMMDD) of the live patch, null when unknown (then only the newest day is returned).
 * Boards: units on the newest day = playRate * the day's boards * mean lineup size; older days
 * have no board count (null). A comp's boards are those of the variants Tencent lists, fewer
 * than the comp file's (which come from the detail), so compare days with days only.
 * Returns { days, report }.
 */
export function buildDays(rk, tierFile, dd, header, deps, { floors, patchStart, prevPatch, slots }) {
  const report = { days: 0, compsSkipped: null, unknown: 0 };
  const byDate = new Map();
  for (const c of COSTS) {
    for (const x of rk.unitDays?.[c]?.details || []) {
      if (!dd.champs.includes(x.hero_id)) {
        report.unknown++;
        continue;
      }
      for (const l of x.list || []) {
        if (!/^\d{8}$/.test(l.cycle) || num(l.avg_rank) == null) continue;
        if (!byDate.has(l.cycle)) byDate.set(l.cycle, new Map());
        byDate.get(l.cycle).set(x.hero_id, l);
      }
    }
  }
  const dates = [...byDate.keys()].sort().reverse();
  if (!dates.length) return { days: [], report };
  const newest = dates[0];

  // The newest day's comps: only when the list's date is the unit rows' date or the day after (Tencent's label).
  let dayBoards = null;
  const comps = {};
  const day = rk.compsDay;
  if (!day || day.error) report.compsSkipped = day?.error || 'no comp list';
  else if (![newest, nextDay(newest)].includes(String(day.dtstatdate))) report.compsSkipped = `comp list is ${day.dtstatdate}, units ${newest}`;
  else {
    const groups = day.main_traits_data || [];
    dayBoards = deps.tierBoards(groups);
    for (const g of groups) {
      let id;
      try {
        id = deps.compId(g);
      } catch {
        report.unknown++;
        continue;
      }
      const rows = g.info.list.map((v) => ({ n: +v.use_num, avg: num(v.avg_rank) })).filter((r) => r.n > 0 && r.avg != null);
      const boards = rows.reduce((s, r) => s + r.n, 0);
      if (boards < floors.option) continue;
      comps[id] = [round(wmean(rows.map((r) => [r.n, r.avg])), 2), dayBoards ? round(boards / dayBoards, 5) : null, boards];
    }
  }

  const days = [];
  for (const date of dates) {
    const inPatch = patchStart ? date >= patchStart : date === newest;
    const patch = inPatch ? header.patch : prevPatch;
    if (!patch) continue;
    const units = {};
    for (const [unit, l] of byDate.get(date)) {
      const rate = num(l.use_rate);
      const boards = date === newest && dayBoards && rate != null ? Math.round(rate * dayBoards * slots) : null;
      units[unit] = [round(num(l.avg_rank), 2), round(rate, 6), boards];
    }
    days.push({ date: dateOf(date), patch, comps: date === newest ? comps : {}, units });
  }
  report.days = days.length;
  return { days: days.sort((a, b) => (a.date < b.date ? -1 : 1)), report };
}

/**
 * The tier's history after a run: the previous days, with each day the run knows replaced
 * (units always; comps only when the run has any for that day, since only the newest day has),
 * sorted oldest first, at most `limit` days.
 */
export function mergeHistory(prevDays, newDays, limit = HISTORY_DAYS) {
  const by = new Map((prevDays || []).map((d) => [d.date, d]));
  for (const d of newDays) {
    const old = by.get(d.date);
    by.set(d.date, {
      date: d.date,
      patch: d.patch,
      comps: Object.keys(d.comps).length ? d.comps : (old?.comps ?? {}),
      units: Object.keys(d.units).length ? d.units : (old?.units ?? {}),
    });
  }
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(-limit);
}

/** The history file of a tier. */
export function historyFile(tier, days, header) {
  return {
    schema: SCHEMA,
    region: header.region,
    tier,
    fetchedAt: header.fetchedAt,
    // [avgPlace, playRate, boards]; boards is null for days learned afterwards (units) and are
    // estimates (units) or of the listed variants (comps).
    rows: ['avgPlace', 'playRate', 'boards'],
    from: days[0]?.date ?? null,
    to: days.at(-1)?.date ?? null,
    days,
  };
}

export { Missing as StatsError, nextDay, compact };
