// Builds the `tft` branch: Teamfight Tactics comp statistics the app follows (like `data`).
// For now one source, Tencent's statistics for the Chinese servers (cn.mjs); Riot's regions come
// later into the same shape, never merged with CN.
//
//   node build.mjs --out <dir> [--prev <dir>] [--raw <dir>] [--from-raw <file.json.gz>]
//
// --prev is the branch as it is: older patches carry over (two patches are kept) and the run says
// whether anything changed. --out gets the whole new branch tree. --raw gets what Tencent sent
// (no player data in it), kept as a run artifact; --from-raw builds from such a file instead of
// asking Tencent again.
//
// Output: index.json lists each patch's files; <patch>/cn/<tier>.json holds a rank tier's comps,
// <patch>/cn/<tier>.stats.json its unit, item, trait and augment statistics, <patch>/set.json the
// set's static data, <patch>/ref/<lang>.json the reference files (every unit, trait, item and augment
// with its text, in eight languages: ref.mjs, docs/tft-ref-format.md) and history/cn/<tier>.json up
// to 90 days of daily numbers (see stats.mjs). A failure building the reference files is logged
// and the rest is still published.
//
// The run fails, and the branch keeps its last good copy, when Tencent's patch is not Data
// Dragon's, when no comps come back, or when too many comps fail or have unknown ids (one unknown
// id alone may cost more comps than the rest: MAX_DROPPED, MAX_LOST).

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as cn from './cn.mjs';
import { dataDragon, patchOf } from './dd.mjs';
import { buildRefs } from './ref.mjs';
import { collectRankings, buildTierStats, buildSet, buildDays, fitPatchDays, mergeHistory, historyFile, pool, StatsError } from './stats.mjs';

export const SCHEMA = 1;
export const RIOT_TIER = 'master';
export const RIOT_REGIONS = {
  kr: { slug: 'kr', name: 'KR' },
  euw1: { slug: 'euw', name: 'EUW' },
  na1: { slug: 'na', name: 'NA' },
};
export const RIOT_COMBINED = { slug: 'riot', name: 'KR+EUW+NA' };

/** Below these, a row is not shown: a comp or build needs 150 boards, an option (augment, item) 30. */
export const FLOORS = { comp: 150, build: 150, option: 30 };

/**
 * A comp is ranked (listed among the best) only with this share of its tier's boards, and at least
 * FLOORS.comp boards. Smaller comps above FLOORS.comp are still listed, below, as small samples.
 */
export const RANK_SHARE = 0.0005;

/** Share of a tier's comps that may fail or have unknown ids before the run fails, not counting
 *  those lost to the tier's most common unknown id: one new or renamed unit must not stop the data. */
export const MAX_DROPPED = 0.1;

/** Share of a tier's comps that may be lost in all, that id's included. */
export const MAX_LOST = 0.25;

/** Placements 1-8 spread evenly have this standard deviation; real comps spread less, so the
 *  interval this gives is a little wider than the true one. */
const PLACEMENT_SD = Math.sqrt(63 / 12);

const BUILDS_PER_COMP = 8;
const CONCURRENCY = 4;

export class BuildError extends Error {}

const num = (v) => (v === '' || v == null || Number.isNaN(+v) ? null : +v);
const round = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
export const ci95 = (boards) => (boards > 0 ? round((1.96 * PLACEMENT_SD) / Math.sqrt(boards), 2) : null);

/**
 * Everything Tencent sends for one run. The client is cn.mjs, or a stand-in in tests. A failed
 * comp list fails the run; a failed comp detail is recorded and that comp left out.
 */
export async function collectCn(client = cn, { log = () => {} } = {}) {
  const fetchedAt = new Date().toISOString();
  const st = await client.staticData();
  const tiers = {};
  for (const [name, tier] of Object.entries(cn.TIERS)) {
    const list = await client.comps({ tier });
    const groups = list.main_traits_data || [];
    const details = new Array(groups.length).fill(null);
    await pool(groups, CONCURRENCY, async (g, i) => {
      const v = g.info?.list?.[0];
      if (!v) return;
      const params = cn.variantParams(g, v, { tier });
      try {
        const detail = await client.compDetail(params);
        const byLevel = name === 'all' ? await client.compByLevel(params) : null;
        // Positions and per-unit stats are extras: a failure leaves that part out, not the comp.
        const extra = async (call) => {
          try {
            return { data: await call(params) };
          } catch (e) {
            return { params, error: String(e?.message || e) };
          }
        };
        const [positions, units] = await Promise.all([extra(client.compPositions), extra(client.compUnits)]);
        details[i] = { params, detail, byLevel, positions, units };
      } catch (e) {
        details[i] = { params, error: String(e?.message || e) };
      }
    });
    const extrasFailed = details.filter((d) => d?.positions?.error || d?.units?.error).length;
    log(`${name}: ${groups.length} comps, ${details.filter((d) => d?.error).length} details failed, ${extrasFailed} with positions or unit stats failed`);
    // Unit, item and day rankings; a failed call is kept as { error } (see buildTierStats).
    const rankings = await collectRankings(client, tier, st.version);
    const failedRankings = Object.values({ ...rankings.units, items: rankings.items }).filter((a) => a?.error).length;
    log(`${name}: rankings, ${failedRankings} failed`);
    tiers[name] = { list, details, rankings };
  }
  return { fetchedAt, static: st, tiers };
}

/** Lookups from Tencent's static data. */
function lookups(st, dd) {
  const { units, traits } = cn.idMaps(st);
  const levels = new Map([...st.race.data, ...st.job.data].map((t) => [t.traitId, Object.keys(t.level || {}).map(Number).sort((a, b) => a - b)]));
  const ddSets = { champs: new Set(dd.champs), traits: new Set(dd.traits), items: new Set(dd.items), augments: new Set(dd.augments) };
  return {
    unit: (id) => (ddSets.champs.has(units.get(id)) ? units.get(id) : null),
    trait: (id) => (ddSets.traits.has(traits.get(id)) ? traits.get(id) : null),
    item: (id) => (ddSets.items.has(id) ? id : null),
    augment: (id) => (ddSets.augments.has(id) ? id : null),
    levels: (id) => levels.get(id) || [],
    recipes: cn.recipes(st),
  };
}

class Unknown extends Error {}
const must = (v, what) => {
  if (!v) throw new Unknown(what);
  return v;
};

function traitList(list, L) {
  return list.map((t) => {
    const count = +t.chess_num;
    const steps = L.levels(t.trait_id);
    const reached = steps.filter((s) => s <= count);
    return {
      id: must(L.trait(t.trait_id), `trait ${t.trait_id}`),
      count,
      breakpoint: reached.at(-1) ?? null,
      step: reached.length,
      steps: steps.length,
    };
  });
}

/** Component items a set of completed items takes; `core` marks the carry's. */
export function components(carryItems, otherItems, recipes) {
  const counts = new Map();
  const notCrafted = [];
  const add = (item, core) => {
    const parts = recipes.get(item);
    if (!parts) return notCrafted.push(item);
    for (const p of parts) {
      const c = counts.get(p) || { id: p, count: 0, core: false };
      c.count += 1;
      c.core ||= core;
      counts.set(p, c);
    }
  };
  carryItems.forEach((i) => add(i, true));
  otherItems.forEach((i) => add(i, false));
  const list = [...counts.values()].sort((a, b) => b.core - a.core || b.count - a.count || a.id.localeCompare(b.id));
  return { list, notCrafted: [...new Set(notCrafted)] };
}

/**
 * Hex positions (`tft_lineup_position`), checked 2026-12-12 on 413 comps of all five rank filters.
 *
 * Rows: Tencent's `y` runs 1-4 and `x` 1-7. Across all comps (2087 units with positions) the mean
 * y of ranged units (attack range 4+) is 1.05 and of range-1 units 3.39; by role, mages and
 * marksmen sit at 1.0-1.1 and magic / physical tanks at 3.6-3.7; the most common single hex is
 * y=4 for melee and y=1 for ranged. So y=1 is the back row and y=4 the front row (nearest the
 * enemy): row = 5 - y, with row 1 the front.
 * Columns: the data is left-right symmetric (corner hexes x=1 and x=7 are both popular: 247 and 211
 * units at y=1), so nothing in it says which side is which. Taken as the screen convention, x
 * growing to the right: col = x. A board drawn mirrored is the same board.
 *
 * Share: the `use_rate`s of one unit's hexes add up to about 0.9 (at most 1.17), whatever the
 * unit's own use rate (checked in bins of it), so a hex's rate is the share of the boards that
 * contain the unit, not of all the comp's boards. Boards on a hex = share * unit's use rate *
 * the comp's boards, the number the option floor is applied to.
 *
 * `win_rate`: weighted by hex use over 2084 units the mean is 0.46, against the same units' top 1
 * rate of 0.26 and top 4 rate of 0.76 (the carry rows alone: 0.46 against 0.24 and 0.73). It
 * correlates with top 1 (r = 0.67) more than with top 4 (r = 0.35) but equals neither, so it is
 * published as "unknown" (probably a top-2 or top-3 style cut): a number to compare hexes of one
 * unit with, not a top 1 or top 4 rate.
 *
 * Also in the answer, not published: `final_pos_data` is one recommended end board (each unit's
 * best hex, no share or rate), `excessive_content_data` the most common transition board for each
 * player level 3-9 (its units, what was added or dropped since the level before, use / win rate
 * of that board, positions) and `..._top5` the five most common per level. Neither is "the most
 * common final boards", so `positions.boards` is left out.
 */
export const POSITION_RATE_KIND = 'unknown';
const MAX_HEXES = 5;

/**
 * Units a comp barely plays (under 5% of its boards) are noise in its unit table, and the 20 rows
 * Tencent sends per comp more than doubled the tier files.
 */
export const KEY_UNIT_MIN_SHARE = 0.05;

/**
 * Transition boards (`excessive_content_data_top5` of `tft_lineup_position`): per player level 3-9
 * (level 10 appears rarely), the five most common boards of the comp at that level, of which the
 * top 3 are published. Checked 2026-12-12 on 219 comps:
 * - `use_rate` is the share of the comp's boards that look like this board at that level (a
 *   level's five add up to 0.2 at level 3-6 and 0.8 at level 9, so it is not a share of the level's
 *   boards). Boards estimated = share * the comp's boards, the number the option floor is applied
 *   to; it is an estimate because the comp's boards are counted over all levels.
 * - `win_rate` is not the hex one: it rises with level (mean 0.51 at level 3, 0.67 at 8, 0.74 at 9)
 *   where the hex one averages 0.46, and correlates with the comp's top 1 and top 4 rates only
 *   weakly (r = -0.2 to 0.6 by level). At level 9 its mean is near the comp's top 4 (0.74 against
 *   0.76), but not elsewhere, so it is published as "unknown" in `transitionsRateKind`.
 * - Tencent's own `diff` (in `excessive_content_data`, rank 1 only) is the board against the rank 1
 *   board of the level before (matches on 1436 of 1436 boards); the same is computed here for every
 *   board: `added` and `dropped` against the previous level's top board, and all of the units added
 *   for the first level.
 */
export const TRANSITION_RATE_KIND = 'unknown';
const TRANSITION_BOARDS = 3;
const BOARD_ROWS = 4;

const ITEM_KINDS = { 1: 'emblem', 2: 'radiant', 4: 'artifact', 5: 'item' };

/**
 * Maps rows, leaving out (and naming in `unknown`) each row with an id Data Dragon lacks. Tencent
 * knows a few augments Data Dragon does not (e.g. `DA_19_PyramidScheme_Level2`); a comp loses only
 * that row, never its numbers.
 */
function known(rows, fn, unknown) {
  const out = [];
  for (const r of rows || []) {
    try {
      out.push(fn(r));
    } catch (e) {
      if (!(e instanceof Unknown)) throw e;
      unknown.add(e.message);
    }
  }
  return out;
}

/**
 * One comp of a tier, from its group row and its detail. Throws Unknown when its carry or main
 * traits are not in Data Dragon; rows inside it with unknown ids are left out and counted.
 */
function comp(group, entry, tierBoards, L, floors, tier) {
  const unknown = new Set();
  const carry = must(L.unit(group.info.main_c_chess_id), `unit ${group.info.main_c_chess_id}`);
  const traits = traitList(group.main_trait_list, L);
  const d = entry.detail;

  const levelRows = (d.level_data || []).map((l) => ({ level: +l.degree, boards: +l.info.use_num, avgPlace: num(l.info.avg_rank) }));
  const boards = levelRows.reduce((n, l) => n + l.boards, 0);
  const carryRow = (d.key_champion_data || []).find((k) => k.chess_id === group.info.main_c_chess_id);
  const avgPlace = boards ? levelRows.reduce((s, l) => s + l.avgPlace * l.boards, 0) / boards : null;

  const variants = new Map();
  known(group.info.list, (v) => {
    const units = [...new Set(v.lineup)].map((u) => must(L.unit(u), `unit ${u}`));
    const core = [...new Set(v.core_chess)].map((u) => must(L.unit(u), `unit ${u}`));
    const flex = [...new Set(v.free_chess)].map((u) => must(L.unit(u), `unit ${u}`));
    const carryItems = v.main_c_chess_equip.map((i) => must(L.item(i), `item ${i}`));
    const assistUnit = v.assist_chess?.[0] ? must(L.unit(v.assist_chess[0]), `unit ${v.assist_chess[0]}`) : null;
    const assistItems = (v.assist_chess_equip || []).map((i) => must(L.item(i), `item ${i}`));
    const b = +v.use_num;
    // Tencent lists some boards more than once (rows that differ only in rank or trend fields).
    const key = JSON.stringify([units, core, flex, carryItems, assistUnit, assistItems, v.sub_trait_list]);
    if (variants.has(key) && variants.get(key).boards >= b) return;
    variants.set(key, {
      core,
      flex,
      minorTraits: traitList(v.sub_trait_list, L),
      carryItems,
      assist: assistUnit ? { unit: assistUnit, items: assistItems } : null,
      boards: b,
      avgPlace: num(v.avg_rank),
      ci95: ci95(b),
      top1: num(v.top_1_rate),
      top4: num(v.top_4_rate),
      components: components(carryItems, assistItems, L.recipes),
    });
  }, unknown);
  const allBuilds = [...variants.values()];
  const builds = allBuilds.filter((v) => v.boards >= floors.build).sort((a, b) => a.avgPlace - b.avgPlace || b.boards - a.boards).slice(0, BUILDS_PER_COMP);

  const augments = known(d.augment_data, (a) => ({
      id: must(L.augment(a.rune_id), `augment ${a.rune_id}`),
      boards: +a.info.use_num,
      avgPlace: round(num(a.info.avg_rank), 2),
      byPick: ['1', '2', '3'].map((p) => round(num(a.info[`${p}_avg_rank`]), 2)),
    }), unknown).filter((a) => a.boards >= floors.option);

  const unitItems = known(d.key_champion_units_data, (u) => ({
    unit: must(L.unit(u.chess_id), `unit ${u.chess_id}`),
    items: known(u.equip_list, (e) => ({ id: must(L.item(e.equip_id), `item ${e.equip_id}`), boards: +e.use_num, avgPlace: round(num(e.avg_rank), 2) }), unknown)
      .filter((e) => e.boards >= floors.option),
  }), unknown).filter((u) => u.items.length);

  const itemHolders = (d.equip_data || []).flatMap((group) =>
    known(group.list, (e) => ({
      kind: ITEM_KINDS[group.equip_type] || 'other',
      item: must(L.item(e.info.equip_id), `item ${e.info.equip_id}`),
      holders: known(e.list, (h) => ({ unit: must(L.unit(h.chess_id), `unit ${h.chess_id}`), boards: +h.use_num, avgPlace: num(h.avg_rank), top1: num(h.top_1_rate), top4: num(h.top_4_rate) }), unknown)
        .filter((h) => h.boards >= floors.option),
    }), unknown).filter((e) => e.holders.length));

  // Per-unit numbers: `tft_lineup_key_chess` (all units, with top 1 and the change since last
  // period) when it answered, else the detail's own `key_champion_data` (fewer units, no top 1).
  const periodOk = (x) => x && (!x.period || !d.period || x.period === d.period);
  const keyRows = periodOk(entry.units?.data) ? entry.units.data.key_champion_data || [] : [];
  const unitShare = new Map(keyRows.map((k) => [k.chess_id, num(k.info?.use_rate)]));
  const keyUnits = keyRows.length
    ? known(keyRows, (k) => ({
        unit: must(L.unit(k.chess_id), `unit ${k.chess_id}`),
        use: num(k.info.use_rate),
        share: round(num(k.info.use_rate), 3),
        stars: [round(num(k.info['3_star_percent']), 3)],
        items: round(num(k.info.equip_num), 2),
        avgPlace: round(num(k.info.avg_rank), 2),
        top1: round(num(k.info.top_1_rate), 3),
        top4: round(num(k.info.top_4_rate), 3),
        change: round(num(k.info.avg_rank_cycle), 2),
      }), unknown)
      .filter((k) => k.use >= KEY_UNIT_MIN_SHARE && k.use * boards >= floors.option)
      .map(({ use, ...k }) => k)
    : known(d.key_champion_data, (k) => ({
        unit: must(L.unit(k.chess_id), `unit ${k.chess_id}`),
        share: round(num(k.info.use_rate), 4),
        stars: ['1', '2', '3'].map((s) => round(num(k.info[`${s}_star_percent`]), 4)),
        items: round(num(k.info.equip_num), 2),
        avgPlace: round(num(k.info.avg_rank), 2),
        top4: round(num(k.info.top_4_rate), 4),
      }), unknown);

  // Where each unit stands (see POSITION_RATE_KIND). Left out when Tencent has none for the comp.
  const posRows = periodOk(entry.positions?.data) ? entry.positions.data.content_pos_data || [] : [];
  const posUnits = known(posRows, (u) => {
    const unit = must(L.unit(u.chess_id), `unit ${u.chess_id}`);
    const unitBoards = boards * (unitShare.get(u.chess_id) ?? 1);
    const hexes = (u.position_data || [])
      .map((p) => ({ row: BOARD_ROWS + 1 - +p.position.y, col: +p.position.x, use: num(p.use_rate), rate: round(num(p.win_rate), 3) }))
      .filter((h) => h.row >= 1 && h.row <= BOARD_ROWS && h.col >= 1 && h.col <= 7 && h.use != null && h.use * unitBoards >= floors.option)
      .sort((a, b) => b.use - a.use)
      .slice(0, MAX_HEXES)
      .map(({ row, col, use, rate }) => ({ row, col, share: round(use, 3), rate }));
    return { unit, hexes };
  }, unknown).filter((u) => u.hexes.length);
  // Transition boards by player level (see TRANSITION_RATE_KIND).
  const unitList = (ids) => known(ids, (u) => must(L.unit(u), `unit ${u}`), unknown);
  const transRows = (periodOk(entry.positions?.data) ? entry.positions.data.excessive_content_data_top5 || [] : [])
    .map((g) => ({ level: +g.degree, items: g.items || [] }))
    .filter((g) => g.level > 0 && g.items.length)
    .sort((a, b) => a.level - b.level);
  let before = [];
  const transitions = [];
  for (const g of transRows) {
    const top = [...g.items].sort((a, b) => num(a.rank) - num(b.rank))[0];
    const rows = g.items
      .map((b) => ({ b, use: num(b.use_rate) }))
      .filter((r) => r.use != null && r.use * boards >= floors.option)
      .sort((a, b) => b.use - a.use)
      .slice(0, TRANSITION_BOARDS)
      .map(({ b, use }) => ({
        units: unitList(b.lineup),
        added: unitList(b.lineup.filter((u) => !before.includes(u))),
        dropped: unitList(before.filter((u) => !b.lineup.includes(u))),
        share: round(use, 3),
        rate: round(num(b.win_rate), 3),
        n: Math.round(use * boards),
      }));
    if (rows.length) transitions.push({ level: g.level, boards: rows });
    before = top.lineup;
  }
  const positions = posUnits.length ? { rateKind: POSITION_RATE_KIND, units: posUnits } : null;

  const byLevel = (entry.byLevel?.level_change_lineup_data || [])
    .map((l) => ({
      level: +l.level,
      avgPlace: num(l.avg_rank),
      boards: known(l.list, (b) => ({
          units: [...new Set(b.lineup)].map((u) => must(L.unit(u), `unit ${u}`)),
          traits: traitList(b.main_trait_list, L),
          boards: +b.use_num,
          avgPlace: num(b.avg_rank),
          top1: num(b.top_1_rate),
          top4: num(b.top_4_rate),
        }), unknown)
        .filter((b) => b.boards >= floors.build)
        .slice(0, 3),
    }))
    .filter((l) => l.boards.length)
    .sort((a, b) => a.level - b.level);

  return {
    id: `${carry}~${traits.map((t) => `${t.id}.${t.count}`).join('+')}`,
    tier,
    carry,
    traits,
    boards,
    playRate: tierBoards ? round(boards / tierBoards, 5) : null,
    avgPlace: round(avgPlace, 2),
    ci95: ci95(boards),
    top1: round(num(carryRow?.info.top_1_rate), 4),
    top4: round(num(carryRow?.info.top_4_rate), 4),
    levels: levelRows.map((l) => ({ ...l, share: boards ? round(l.boards / boards, 4) : null })),
    keyUnits,
    ...(positions && { positions }),
    ...(transitions.length && { transitions, transitionsRateKind: TRANSITION_RATE_KIND }),
    builds,
    hiddenBuilds: allBuilds.length - builds.length,
    augments,
    unitItems,
    itemHolders,
    byLevel,
    unknownRows: [...unknown],
  };
}

/**
 * All boards of a tier, estimated from rows that give both a count and a share
 * (`use_num / use_rate`); the median of rows with a share of at least 0.2% (Tencent rounds shares
 * to 4 decimals). Null when no row is large enough.
 */
export function tierBoards(groups) {
  const rows = groups.flatMap((g) => g.info?.list || []).filter((v) => num(v.use_rate) >= 0.002 && num(v.use_num) > 0);
  if (!rows.length) return null;
  const r = rows.map((v) => +v.use_num / +v.use_rate).sort((a, b) => a - b);
  return Math.round(r[r.length >> 1]);
}

const dateOf = (yyyymmdd) => (/^\d{8}$/.test(yyyymmdd || '') ? `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6)}` : null);

/** The published CN file from one run's raw data. Throws BuildError when it must not publish. */
export function buildCn(raw, dd, { floors = FLOORS, maxDropped = MAX_DROPPED, log = () => {} } = {}) {
  const { st, repairs } = cn.repairUnits(raw.static, dd);
  const patch = st.version;
  if (patchOf(dd.version) !== patch) throw new BuildError(`Tencent's static data is patch ${patch}, Data Dragon ${dd.version}: not publishing mixed patches`);
  const L = lookups(st, dd);
  const report = { patch, repairs, tiers: {} };
  for (const r of repairs) log(`::warning::Tencent unit ${r.id} is named ${r.from}; using ${r.to}`);
  const tiers = {};
  let statDate = null;

  for (const [name, { list, details }] of Object.entries(raw.tiers)) {
    const groups = list.main_traits_data || [];
    if (list.period && list.period !== patch && groups.length) throw new BuildError(`${name}: comps are patch ${list.period}, static data ${patch}`);
    if (name === 'all' && !groups.length) throw new BuildError('no comps for all ranks');
    statDate ??= dateOf(list.dtstatdate);
    const total = tierBoards(groups);
    const comps = [];
    const dropped = { failed: [], unknown: [], otherPatch: 0, small: 0, unknownRows: new Set() };
    groups.forEach((g, i) => {
      const entry = details[i];
      if (!entry || entry.error || !entry.detail) return dropped.failed.push(entry?.error || 'no detail');
      if (entry.detail.period && entry.detail.period !== patch) return dropped.otherPatch++;
      try {
        const c = comp(g, entry, total, L, floors, name);
        if (c.boards < floors.comp) return dropped.small++;
        c.unknownRows.forEach((u) => dropped.unknownRows.add(u));
        comps.push(c);
      } catch (e) {
        if (!(e instanceof Unknown)) throw e;
        dropped.unknown.push(e.message);
      }
    });
    const lost = dropped.failed.length + dropped.unknown.length + dropped.otherPatch;
    const perId = new Map();
    for (const u of dropped.unknown) perId.set(u, (perId.get(u) || 0) + 1);
    const [topId, topLost] = [...perId].sort((a, b) => b[1] - a[1])[0] || [null, 0];
    if (groups.length && ((lost - topLost) / groups.length > maxDropped || lost / groups.length > MAX_LOST)) {
      throw new BuildError(`${name}: ${lost} of ${groups.length} comps lost (failed ${dropped.failed.length}, unknown ids ${dropped.unknown.length}, other patch ${dropped.otherPatch}): ${[...new Set([...dropped.failed, ...dropped.unknown])].slice(0, 5).join('; ')}`);
    }
    if (topLost) log(`::warning::${name}: ${topLost} of ${groups.length} comps left out for one unknown id: ${topId}`);
    const rankFloor = Math.max(floors.comp, Math.round(RANK_SHARE * (total || 0)));
    for (const c of comps) c.ranked = c.boards >= rankFloor;
    comps.sort((a, b) => b.ranked - a.ranked || a.avgPlace - b.avgPlace || b.boards - a.boards);
    // Tencent counts a board under a comp only when it matches one; the rest (the comps it does
    // not list) are not in any comp, and those boards place worse. Shown so no one reads the
    // listed comps as every board.
    const listed = comps.reduce((n, c) => n + c.boards, 0);
    tiers[name] = {
      boards: total,
      boardsEstimated: true,
      covered: total ? round(listed / total, 4) : null,
      rankFloor,
      comps,
      hidden: { small: dropped.small, failed: dropped.failed.length, unknownIds: dropped.unknown.length, otherPatch: dropped.otherPatch },
    };
    report.tiers[name] = { comps: comps.length, ...tiers[name].hidden, unknown: [...new Set(dropped.unknown)], unknownRows: [...dropped.unknownRows] };
  }

  const header = {
    schema: SCHEMA,
    source: 'tencent',
    region: 'CN',
    queue: 1100,
    set: +String(st.season).split('.S')[1] || null,
    patch,
    ddVersion: dd.version,
    window: 'patch',
    statDate,
    fetchedAt: raw.fetchedAt,
    floors,
  };
  const files = Object.fromEntries(Object.entries(tiers).map(([tier, t]) => [tier, { ...header, tier, ...t }]));

  // Statistics, set data and days. Raw files from before these existed have no rankings: skipped.
  const stats = {};
  const days = {};
  report.stats = {};
  report.history = {};
  // The rankings name units themselves: the same names are put right in them.
  const names = new Map(repairs.map((r) => [r.from, r.to]));
  const rankings = Object.fromEntries(Object.entries(raw.tiers).map(([tier, { rankings: rk }]) => [
    tier,
    rk && names.size ? JSON.parse(JSON.stringify(rk), (k, v) => (['hero_id', 'hero_id2'].includes(k) && names.get(v)) || v) : rk,
  ]));
  const allRk = rankings.all;
  if (allRk) {
    const compId = (g) => {
      const carry = must(L.unit(g.info.main_c_chess_id), `unit ${g.info.main_c_chess_id}`);
      return `${carry}~${traitList(g.main_trait_list, L).map((t) => `${t.id}.${t.count}`).join('+')}`;
    };
    // Days of the live patch among the unit rankings' days (see fitPatchDays), and the patch before.
    const k = fitPatchDays(allRk, patch);
    const dates = [...new Set(Object.values(allRk.unitDays).flatMap((a) => (a.details || []).flatMap((d) => d.list.map((l) => l.cycle))))].filter((c) => /^\d{8}$/.test(c)).sort().reverse();
    const patchStart = k && dates.length >= k ? dates[k - 1] : null;
    const prevPatch = Object.values(allRk.units).flatMap((a) => (a.details || []).flatMap((d) => d.list.map((l) => l.cycle))).filter((c) => /^\d+\.\d+$/.test(c) && c !== patch).sort(byPatch).at(0) ?? null;
    report.history.patchDays = k;
    for (const [tier, file] of Object.entries(files)) {
      const rk = rankings[tier];
      if (!rk) continue;
      try {
        const s = buildTierStats(rk, file, st, dd, header, { floors, maxDropped });
        stats[tier] = s.file;
        report.stats[tier] = s.report;
        const d = buildDays(rk, file, dd, header, { tierBoards, compId }, { floors, patchStart, prevPatch, slots: s.file.estimates.unitsPerBoard });
        days[tier] = d.days;
        report.history[tier] = d.report;
      } catch (e) {
        if (e instanceof StatsError) throw new BuildError(e.message);
        throw e;
      }
    }
    if (!stats.all?.units.length) throw new BuildError('no unit rankings for all ranks');
  }
  const set = buildSet(st, dd, cn.recipes(st), header);
  report.set = set.report;
  return { header, files, report, stats, set: set.file, days };
}

/** A file without the fields that change on every run, for "did anything change". */
const content = (file) => JSON.stringify({ ...file, fetchedAt: null });
const readJson = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);

const PATCH_DIR = /^\d+\.\d+$/;
const byPatch = (a, b) => {
  const [a1, a2] = a.split('.').map(Number);
  const [b1, b2] = b.split('.').map(Number);
  return b1 - a1 || b2 - a2;
};
const KEEP_PATCHES = 2;
/** Without new data, a run still commits when the branch's copy is this old, so the app can tell a
 *  quiet day from a stopped job. */
const REFRESH_AFTER_MS = 20 * 3600 * 1000;

function riotFiles(patch, slug) {
  const base = `${patch}/${slug}/${RIOT_TIER}`;
  return { file: `${base}.json`, statsFile: `${base}.stats.json` };
}

export function riotSource(slug, tier, stats, matches) {
  const { file, statsFile } = riotFiles(tier.patch, slug);
  return {
    source: 'riot', statDate: tier.statDate, fetchedAt: tier.fetchedAt, matches, bracketBasis: tier.bracketBasis,
    tiers: {
      [RIOT_TIER]: {
        file, boards: tier.boards, comps: tier.comps.length, ranked: tier.comps.filter((c) => c.ranked).length, rankFloor: tier.rankFloor,
        stats: { file: statsFile, units: stats.units.length, items: stats.items.length, traits: stats.traits.length, augments: stats.augments.length },
      },
    },
  };
}

function readRiotFile(root, file) {
  const p = path.join(root, file);
  try {
    if (fs.realpathSync(p) !== p || !fs.lstatSync(p).isFile()) return null;
    const bytes = fs.readFileSync(p);
    return { bytes, data: JSON.parse(bytes) };
  } catch {
    return null;
  }
}

/** Keep only complete published pairs under the paths generated for their region and patch. */
function carryRiot(out, prev, target, old) {
  if (!PATCH_DIR.test(target.patch) || !Number.isInteger(target.set) || old?.set !== target.set) return;
  for (const { slug, name } of [...Object.values(RIOT_REGIONS), RIOT_COMBINED]) {
    const source = old.sources?.[slug];
    const entry = source?.tiers?.[RIOT_TIER];
    const { file, statsFile } = riotFiles(target.patch, slug);
    if (source?.source !== 'riot' || entry?.file !== file || entry.stats?.file !== statsFile
      || !Number.isInteger(source.matches) || source.matches < 1 || typeof source.fetchedAt !== 'string'
      || !Number.isFinite(Date.parse(source.fetchedAt)) || !/^\d{4}-\d{2}-\d{2}$/.test(source.statDate)) continue;
    const tier = readRiotFile(prev, file);
    const stats = readRiotFile(prev, statsFile);
    const matchesIndex = (f) => f?.schema === SCHEMA && f.source === 'riot' && f.region === name
      && f.patch === target.patch && f.set === target.set && f.tier === RIOT_TIER
      && f.fetchedAt === source.fetchedAt && f.statDate === source.statDate && f.boards === entry.boards;
    if (!matchesIndex(tier?.data) || !matchesIndex(stats?.data)
      || !Number.isInteger(entry.boards) || entry.boards < 1
      || !Array.isArray(tier.data.comps) || tier.data.comps.some((c) => !c || typeof c !== 'object')
      || !['units', 'items', 'traits', 'augments'].every((key) => Array.isArray(stats.data[key]))) continue;

    fs.mkdirSync(path.join(out, target.patch, slug), { recursive: true });
    fs.writeFileSync(path.join(out, file), tier.bytes);
    fs.writeFileSync(path.join(out, statsFile), stats.bytes);
    target.sources[slug] = riotSource(slug, tier.data, stats.data, source.matches);
  }
}

/**
 * Writes the branch tree to `out`: `index.json`, `<patch>/cn/<tier>.json` (one file per rank
 * tier, so the app reads only the one shown) with its `.stats.json`, `<patch>/set.json`,
 * `history/cn/<tier>.json`, previous Riot snapshots, the previous patch, and a README. `extra` is
 * { stats: {tier: file}, set: file, days: {tier: [day]}, ref: {lang: file} } (the first
 * three from buildCn, `ref` from ref.mjs; without `ref` the patch's reference files of `prev` stay). History carries over from
 * `prev` (the branch is replaced whole on each publish, so a file not written here is gone).
 * Returns whether it differs from `prev` enough to commit.
 */
export function writeBranch(out, prev, header, files, now = Date.now(), extra = {}) {
  fs.mkdirSync(out, { recursive: true });
  const prevDir = prev && fs.existsSync(prev) ? fs.realpathSync(prev) : null;
  const prevIndex = prevDir ? readJson(path.join(prevDir, 'index.json')) : null;
  const prevPatches = prevDir ? fs.readdirSync(prevDir).filter((d) => PATCH_DIR.test(d)) : [];
  const patches = [...new Set([header.patch, ...prevPatches])].sort(byPatch).slice(0, KEEP_PATCHES);
  for (const p of patches) {
    if (p === header.patch) continue;
    const from = path.join(prevDir, p);
    fs.cpSync(from, path.join(out, p), {
      recursive: true,
      filter: (file) => ['', 'cn', 'set.json', 'ref'].includes(path.relative(from, file).split(path.sep)[0]),
    });
  }
  const dir = path.join(out, header.patch, 'cn');
  fs.mkdirSync(dir, { recursive: true });
  const written = []; // [relative path, content] of what this run produced, for "did anything change"
  const put = (rel, file) => {
    fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    fs.writeFileSync(path.join(out, rel), JSON.stringify(file) + '\n');
    written.push([rel, file]);
  };
  for (const [tier, file] of Object.entries(files)) put(`${header.patch}/cn/${tier}.json`, file);
  for (const [tier, file] of Object.entries(extra.stats || {})) put(`${header.patch}/cn/${tier}.stats.json`, file);
  if (extra.set) put(`${header.patch}/set.json`, extra.set);
  if (extra.ref) for (const [lang, file] of Object.entries(extra.ref)) put(`${header.patch}/ref/${lang}.json`, file);
  else if (prev && fs.existsSync(path.join(prev, header.patch, 'ref'))) fs.cpSync(path.join(prev, header.patch, 'ref'), path.join(out, header.patch, 'ref'), { recursive: true });
  // History: the previous days of every tier, plus what this run learned.
  const histTiers = new Set([...Object.keys(extra.days || {})]);
  const prevHist = path.join(prev || '', 'history', 'cn');
  if (prev && fs.existsSync(prevHist)) for (const n of fs.readdirSync(prevHist)) if (n.endsWith('.json')) histTiers.add(n.slice(0, -5));
  const history = {};
  for (const tier of [...histTiers].sort()) {
    const old = prev ? readJson(path.join(prevHist, `${tier}.json`)) : null;
    const days = mergeHistory(old?.days, extra.days?.[tier] || []);
    if (!days.length) continue;
    const f = historyFile(tier, days, header);
    // Untouched since the previous run: keep its fetchedAt, so it does not count as a change.
    if (old && content({ ...f, fetchedAt: null }) === content({ ...old, fetchedAt: null })) f.fetchedAt = old.fetchedAt;
    put(`history/cn/${tier}.json`, f);
    history[tier] = { file: `history/cn/${tier}.json`, from: f.from, to: f.to, days: days.length };
  }

  const patchInfo = (p) => {
    const refDir = path.join(out, p, 'ref');
    const ref = {};
    for (const name of fs.existsSync(refDir) ? fs.readdirSync(refDir).filter((n) => n.endsWith('.json')).sort() : []) {
      const f = readJson(path.join(refDir, name));
      ref[name.slice(0, -5)] = { file: `${p}/ref/${name}`, missing: f.missing };
    }
    const tierDir = path.join(out, p, 'cn');
    const tiers = {};
    let head = null;
    for (const name of fs.existsSync(tierDir) ? fs.readdirSync(tierDir).filter((n) => n.endsWith('.json') && !n.endsWith('.stats.json')).sort() : []) {
      const f = readJson(path.join(tierDir, name));
      head ??= f;
      const entry = { file: `${p}/cn/${name}`, boards: f.boards, comps: f.comps.length, ranked: f.comps.filter((c) => c.ranked).length, rankFloor: f.rankFloor };
      const s = readJson(path.join(tierDir, name.replace(/\.json$/, '.stats.json')));
      if (s) entry.stats = { file: `${p}/cn/${f.tier}.stats.json`, units: s.units.length, items: s.items.length, traits: s.traits.length, augments: s.augments.length };
      tiers[f.tier] = entry;
    }
    return {
      patch: p,
      set: head?.set ?? null,
      ...(fs.existsSync(path.join(out, p, 'set.json')) && { setData: { file: `${p}/set.json` } }),
      ...(Object.keys(ref).length && { ref }),
      ddVersion: head?.ddVersion ?? null,
      sources: { cn: { statDate: head?.statDate ?? null, fetchedAt: head?.fetchedAt ?? null, tiers } },
    };
  };
  const entries = patches.map(patchInfo);
  const legacy = prevIndex?.schema === SCHEMA ? prevIndex : null;
  if (Array.isArray(legacy?.patches)) {
    for (const entry of entries) carryRiot(out, prevDir, entry, legacy.patches.find((p) => p?.patch === entry.patch));
  }
  const flags = Object.fromEntries(Object.entries(legacy?.flags || {}).filter(([, enabled]) => typeof enabled === 'boolean'));
  const index = { schema: SCHEMA, current: header.patch, updatedAt: header.fetchedAt, patches: entries, ...(Object.keys(flags).length && { flags }), ...(Object.keys(history).length && { history: { cn: history } }) };
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 1) + '\n');
  fs.writeFileSync(path.join(out, 'README.md'), 'Written by .github/workflows/tft-data.yml on main. Do not edit by hand.\n');

  const prevFiles = written.map(([rel]) => (prev ? readJson(path.join(prev, rel)) : null));
  const same = prevFiles.every((f, i) => f && content(f) === content(written[i][1])) && prevIndex?.patches?.length === index.patches.length;
  const fetched = prevFiles[0]?.fetchedAt ? Date.parse(prevFiles[0].fetchedAt) : 0;
  return { changed: !same || now - fetched > REFRESH_AFTER_MS, index };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
}

async function main() {
  const out = arg('--out');
  if (!out) throw new Error('usage: node build.mjs --out <dir> [--prev <dir>] [--raw <dir>]');
  const prev = arg('--prev');
  const rawDir = arg('--raw');
  const fromRaw = arg('--from-raw');
  const collect = fromRaw ? Promise.resolve(JSON.parse(zlib.gunzipSync(fs.readFileSync(fromRaw)))) : collectCn(cn, { log: console.log });
  const [raw, dd] = await Promise.all([collect, dataDragon()]);
  if (rawDir && !fromRaw) {
    fs.mkdirSync(rawDir, { recursive: true });
    fs.writeFileSync(path.join(rawDir, `cn-${raw.fetchedAt.replace(/[:.]/g, '-')}.json.gz`), zlib.gzipSync(JSON.stringify(raw)));
  }
  const { header, files, report, stats, set, days } = buildCn(raw, dd, { log: console.log });
  // The reference files must never stop the statistics: a failure is logged and the previous ones stay.
  let ref = null;
  try {
    const r = await buildRefs(raw.static, dd, header, { log: console.log });
    ref = r.files;
    console.log(JSON.stringify({ ref: r.report }, null, 1));
    const missing = Object.entries(r.report.missing).filter(([, n]) => n);
    if (missing.length) console.log(`::warning::TFT reference texts without a translation: ${missing.map(([l, n]) => `${l} ${n}`).join(', ')} (node tools/tft/ref.mjs --all-missing <dir>)`);
    for (const w of r.report.warnings) console.log(`::warning::${w}`);
  } catch (e) {
    console.log(`::warning::TFT reference files not built: ${e.message}`);
  }
  const { changed } = writeBranch(out, prev, header, files, Date.now(), { stats, set, days, ...(ref && { ref }) });
  console.log(JSON.stringify(report, null, 1));
  const size = (rel) => (fs.existsSync(path.join(out, rel)) ? fs.statSync(path.join(out, rel)).size : 0);
  for (const tier of Object.keys(files)) console.log(`${tier}: ${size(`${header.patch}/cn/${tier}.json`)} bytes, stats ${size(`${header.patch}/cn/${tier}.stats.json`)}, history ${size(`history/cn/${tier}.json`)}`);
  console.log(`set: ${size(`${header.patch}/set.json`)} bytes`);
  for (const lang of ref ? Object.keys(ref) : []) console.log(`ref ${lang}: ${size(`${header.patch}/ref/${lang}.json`)} bytes`);
  console.log(`patch ${header.patch}, data of ${header.statDate}, ${changed ? 'changed' : 'unchanged'}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\npatch=${header.patch}\nstat_date=${header.statDate}\n`);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(new URL(import.meta.url)) === fs.realpathSync(process.argv[1])) {
  main().catch((e) => {
    console.error(e instanceof BuildError ? `Not published: ${e.message}` : e);
    process.exit(1);
  });
}
