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
// Output: index.json lists each patch's files; <patch>/cn/<tier>.json holds a rank tier's comps.
//
// The run fails, and the branch keeps its last good copy, when Tencent's patch is not Data
// Dragon's, when no comps come back, or when too many comps fail or have unknown ids.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import * as cn from './cn.mjs';
import { dataDragon, patchOf } from './dd.mjs';

export const SCHEMA = 1;

/** Below these, a row is not shown: a comp or build needs 150 boards, an option (augment, item) 30. */
export const FLOORS = { comp: 150, build: 150, option: 30 };

/**
 * A comp is ranked (listed among the best) only with this share of its tier's boards, and at least
 * FLOORS.comp boards. Smaller comps above FLOORS.comp are still listed, below, as small samples.
 */
export const RANK_SHARE = 0.0005;

/** Share of a tier's comps that may fail or have unknown ids before the run fails. */
export const MAX_DROPPED = 0.1;

/** Placements 1-8 spread evenly have this standard deviation; real comps spread less, so the
 *  interval this gives is a little wider than the true one. */
const PLACEMENT_SD = Math.sqrt(63 / 12);

const BUILDS_PER_COMP = 8;
const CONCURRENCY = 4;

export class BuildError extends Error {}

const num = (v) => (v === '' || v == null || Number.isNaN(+v) ? null : +v);
const round = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
export const ci95 = (boards) => (boards > 0 ? round((1.96 * PLACEMENT_SD) / Math.sqrt(boards), 2) : null);

async function pool(items, n, fn) {
  const queue = [...items.entries()];
  await Promise.all(Array.from({ length: n }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await fn(next[1], next[0]);
  }));
}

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
        details[i] = { params, detail, byLevel };
      } catch (e) {
        details[i] = { params, error: String(e?.message || e) };
      }
    });
    log(`${name}: ${groups.length} comps, ${details.filter((d) => d?.error).length} details failed`);
    tiers[name] = { list, details };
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

  const keyUnits = known(d.key_champion_data, (k) => ({
    unit: must(L.unit(k.chess_id), `unit ${k.chess_id}`),
    share: round(num(k.info.use_rate), 4),
    stars: ['1', '2', '3'].map((s) => round(num(k.info[`${s}_star_percent`]), 4)),
    items: round(num(k.info.equip_num), 2),
    avgPlace: round(num(k.info.avg_rank), 2),
    top4: round(num(k.info.top_4_rate), 4),
  }), unknown);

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
export function buildCn(raw, dd, { floors = FLOORS, maxDropped = MAX_DROPPED } = {}) {
  const st = raw.static;
  const patch = st.version;
  if (patchOf(dd.version) !== patch) throw new BuildError(`Tencent's static data is patch ${patch}, Data Dragon ${dd.version}: not publishing mixed patches`);
  const L = lookups(st, dd);
  const report = { patch, tiers: {} };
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
    if (groups.length && lost / groups.length > maxDropped) {
      throw new BuildError(`${name}: ${lost} of ${groups.length} comps lost (failed ${dropped.failed.length}, unknown ids ${dropped.unknown.length}, other patch ${dropped.otherPatch}): ${[...new Set([...dropped.failed, ...dropped.unknown])].slice(0, 5).join('; ')}`);
    }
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
  return { header, files, report };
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

/**
 * Writes the branch tree to `out`: `index.json`, `<patch>/cn/<tier>.json` (one file per rank
 * tier, so the app reads only the one shown), the previous patch carried over from `prev`, a
 * README. Returns whether it differs from `prev` enough to commit.
 */
export function writeBranch(out, prev, header, files, now = Date.now()) {
  fs.mkdirSync(out, { recursive: true });
  const prevPatches = prev && fs.existsSync(prev) ? fs.readdirSync(prev).filter((d) => PATCH_DIR.test(d)) : [];
  const patches = [...new Set([header.patch, ...prevPatches])].sort(byPatch).slice(0, KEEP_PATCHES);
  for (const p of patches) {
    if (p !== header.patch) fs.cpSync(path.join(prev, p), path.join(out, p), { recursive: true });
  }
  const dir = path.join(out, header.patch, 'cn');
  fs.mkdirSync(dir, { recursive: true });
  for (const [tier, file] of Object.entries(files)) fs.writeFileSync(path.join(dir, `${tier}.json`), JSON.stringify(file) + '\n');

  const patchInfo = (p) => {
    const tierDir = path.join(out, p, 'cn');
    const tiers = {};
    let head = null;
    for (const name of fs.existsSync(tierDir) ? fs.readdirSync(tierDir).filter((n) => n.endsWith('.json')).sort() : []) {
      const f = readJson(path.join(tierDir, name));
      head ??= f;
      tiers[f.tier] = { file: `${p}/cn/${name}`, boards: f.boards, comps: f.comps.length, ranked: f.comps.filter((c) => c.ranked).length, rankFloor: f.rankFloor };
    }
    return { patch: p, set: head?.set ?? null, ddVersion: head?.ddVersion ?? null, sources: { cn: { statDate: head?.statDate ?? null, fetchedAt: head?.fetchedAt ?? null, tiers } } };
  };
  const index = { schema: SCHEMA, current: header.patch, updatedAt: header.fetchedAt, patches: patches.map(patchInfo) };
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 1) + '\n');
  fs.writeFileSync(path.join(out, 'README.md'), 'Written by .github/workflows/tft-data.yml on main. Do not edit by hand.\n');

  const prevIndex = prev ? readJson(path.join(prev, 'index.json')) : null;
  const prevFiles = Object.keys(files).map((tier) => (prev ? readJson(path.join(prev, header.patch, 'cn', `${tier}.json`)) : null));
  const same = prevFiles.every((f, i) => f && content(f) === content(Object.values(files)[i])) && prevIndex?.patches?.length === index.patches.length;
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
  const { header, files, report } = buildCn(raw, dd);
  const { changed } = writeBranch(out, prev, header, files);
  console.log(JSON.stringify(report, null, 1));
  for (const tier of Object.keys(files)) console.log(`${tier}: ${fs.statSync(path.join(out, header.patch, 'cn', `${tier}.json`)).size} bytes`);
  console.log(`patch ${header.patch}, data of ${header.statDate}, ${changed ? 'changed' : 'unchanged'}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\npatch=${header.patch}\nstat_date=${header.statDate}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof BuildError ? `Not published: ${e.message}` : e);
    process.exit(1);
  });
}
