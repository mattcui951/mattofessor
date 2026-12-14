// The Riot aggregator (riot-build.mjs) on the scrubbed fixture (fixtures/riot) and on small made-up
// matches: comp grouping, floors, unknown ids, which games count, what is published and what is not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildRiot, makeBoard, setLookups, MIN_MATCHES } from './riot-build.mjs';
import { buildCn, FLOORS, writeBranch } from './build.mjs';

const dir = new URL('./fixtures/riot/', import.meta.url);
const set = JSON.parse(fs.readFileSync(new URL('set.json', dir), 'utf8'));
const L = setLookups(set);
const fixtureLines = () => zlib.gunzipSync(fs.readFileSync(new URL('sample.ndjson.gz', dir))).toString().trim().split('\n').map((l) => JSON.parse(l));
const TINY = { comp: 5, build: 3, option: 2 };

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'riot-build-'));

/** A store with `lines` filed under raw/<patch>/<region>/, and an output with a CN-like index. */
function setup(lines, { patch = '16.24', since = 0, prevPatch = null } = {}) {
  const root = tmp();
  const store = path.join(root, 'store');
  const out = path.join(root, 'out');
  const by = {};
  for (const l of lines) (by[l.region] ??= []).push(l);
  for (const [region, ls] of Object.entries(by)) {
    const d = path.join(store, 'raw', patch, region);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, '20261213T000000Z.ndjson.gz'), zlib.gzipSync(ls.map((l) => JSON.stringify(l)).join('\n') + '\n'));
  }
  fs.mkdirSync(path.join(store, 'state'), { recursive: true });
  fs.writeFileSync(path.join(store, 'state', 'patches.json'), JSON.stringify([{ patch, since }]));
  fs.mkdirSync(path.join(out, patch), { recursive: true });
  fs.writeFileSync(path.join(out, patch, 'set.json'), JSON.stringify(set));
  const cnSources = { cn: { statDate: '2026-12-12', fetchedAt: '2026-12-13T00:00:00.000Z', tiers: { all: { file: `${patch}/cn/all.json`, boards: 1 } } } };
  const patches = [{ patch, set: 19, ddVersion: `${patch}.1`, sources: structuredClone(cnSources) }];
  if (prevPatch) patches.push({ patch: prevPatch, set: 19, ddVersion: `${prevPatch}.1`, sources: structuredClone(cnSources) });
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ schema: 1, current: patch, updatedAt: '2026-12-13T00:00:00.000Z', patches }));
  return { root, store, out };
}
const readOut = (out, rel) => JSON.parse(fs.readFileSync(path.join(out, rel), 'utf8'));
const run = (s, o = {}) => buildRiot({ store: s.store, out: s.out, floors: TINY, minMatches: 5, ...o });

const cnDir = new URL('./fixtures/cn/', import.meta.url);
function writeCn(out, prev, fetchedAt, patch = set.patch) {
  const read = (name) => JSON.parse(fs.readFileSync(new URL(name, cnDir), 'utf8'));
  const cn = buildCn(read('raw.json'), read('dd.json'));
  const stamp = (file) => ({ ...file, patch, fetchedAt });
  const stampFiles = (files) => Object.fromEntries(Object.entries(files).map(([tier, file]) => [tier, stamp(file)]));
  return writeBranch(out, prev, stamp(cn.header), stampFiles(cn.files), Date.parse(fetchedAt), { set: stamp(cn.set), stats: stampFiles(cn.stats) });
}

// ---- made-up matches ---------------------------------------------------------------------

const unit = (id, items = [], tier = 1, rarity = 2) => ({ character_id: id, itemNames: items, name: '', rarity, tier });
const trait = (name, num_units, tier_current, tier_total, style = 1) => ({ name, num_units, style, tier_current, tier_total });
/** A match of 8 participants; `boards[0]` is placed first. Missing ones copy the last. */
function match(id, boards, { time = Date.parse('2026-12-10T12:00:00Z'), region = 'kr', extra = {} } = {}) {
  const ps = Array.from({ length: 8 }, (_, i) => {
    const b = boards[Math.min(i, boards.length - 1)];
    return { placement: i + 1, level: b.level ?? 8, puuid: `p${i + 1}`, units: b.units, traits: b.traits };
  });
  return {
    region,
    foundVia: 'master',
    fetchedAt: '2026-12-13T00:00:00Z',
    ddPatch: '16.24',
    match: {
      metadata: { match_id: id, participants: ps.map((p) => p.puuid) },
      info: { game_datetime: time, queue_id: 1100, tft_game_type: 'standard', endOfGameResult: 'GameComplete', tft_set_number: 19, participants: ps, ...extra },
    },
  };
}
const GRAVES = 'DA_Graves19';
const board = (traits, units) => ({ traits, units });

test('fixture is scrubbed: no real puuid, name, companion, mission or match id', () => {
  const lines = fixtureLines();
  assert.equal(lines.length, 60);
  const text = JSON.stringify(lines);
  assert.ok(!/riotIdGameName|riotIdTagline|companion|missions/.test(text));
  for (const l of lines) {
    assert.match(l.match.metadata.match_id, /^(KR|EUW1|NA1)_\d{1,2}$/);
    assert.equal(l.match.info.gameId, l.match.metadata.match_id);
    assert.deepEqual(l.match.metadata.participants, ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8']);
    assert.deepEqual(l.match.info.participants.map((p) => p.puuid), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8']);
  }
});

test('carry: most completed items, then cost, stars, unit id; components do not count', () => {
  const traits = [trait('DA_Renegade19', 4, 2, 4)];
  const pick = (units) => makeBoard({ placement: 1, level: 8, units, traits }, L).carry.u;
  const cost = (u) => L.cost.get(u);
  // Pick three real units of different costs.
  const byCost = [...L.cost].sort((a, b) => a[1] - b[1]);
  const cheap = byCost[0][0];
  const dear = byCost.at(-1)[0];
  assert.ok(cost(dear) > cost(cheap));
  const I = ['DA_HandOfJustice', 'DA_Quicksilver', 'DA_GiantSlayer'];
  // More completed items wins over everything.
  assert.equal(pick([unit(dear, [I[0]], 3), unit(cheap, [I[0], I[1]], 1)]), cheap);
  // A component is not a completed item.
  assert.equal(pick([unit(dear, [I[0], 'DA_Component_RecurveBow', 'DA_Component_BFSword'], 1), unit(cheap, [I[1], I[2]], 1)]), cheap);
  // Same item count: higher cost.
  assert.equal(pick([unit(cheap, [I[0]], 3), unit(dear, [I[1]], 1)]), dear);
  // Same cost: more stars.
  assert.equal(pick([unit(dear, [I[0]], 1), unit('DA_Graves19', [I[1]], 1), unit(dear, [I[2]], 2)]), dear);
  const same = byCost.filter(([, c]) => c === byCost[0][1]).map(([u]) => u).sort();
  assert.equal(pick([unit(same[1], [I[0]], 2), unit(same[0], [I[1]], 2)]), same[0]);
  assert.equal(pick([unit(same[1], [I[0]], 1), unit(same[0], [I[1]], 2)]), same[0]);
});

test('main traits: active, not unique, by style then units; id carries the breakpoint', () => {
  const bps = L.traits.get('DA_Arcanist19').map((b) => b.count); // 2, 4, 6
  assert.deepEqual(bps, [2, 4, 6]);
  const p = (arc) => ({
    placement: 3,
    level: 8,
    units: [unit(GRAVES, ['DA_HandOfJustice'])],
    traits: [
      trait('DA_Akali_TrueDamage19_UniqueTrait', 1, 3, 1, 3),
      trait('DA_Arcanist19', arc, arc >= 4 ? 2 : 1, 3, arc >= 4 ? 2 : 1),
      trait('DA_Renegade19', 3, 2, 4, 2),
      trait('DA_Bodyguard19', 2, 0, 4, 0), // inactive
      trait('DA_DemonVision19', 3, 1, 3, 1),
    ],
  });
  const b = makeBoard(p(5), L);
  // Style 2 traits first, more units first: Arcanist (5 units, style 2) before Renegade (3 units, style 2).
  assert.deepEqual(b.main.map((t) => `${t.id}.${t.count}`), ['DA_Arcanist19.4', 'DA_Renegade19.3']);
  assert.equal(b.id, 'DA_Graves19~DA_Arcanist19.4+DA_Renegade19.3');
  assert.deepEqual(b.main[0], { id: 'DA_Arcanist19', count: 4, breakpoint: 4, step: 2, steps: 3 });
  assert.ok(!b.main.some((t) => t.id.endsWith('_UniqueTrait')));
  // One unit off the breakpoint (5 vs 4 units): the same comp. 6 units: another.
  assert.equal(makeBoard(p(4), L).id, b.id);
  assert.notEqual(makeBoard(p(6), L).id, b.id);
  // A trait set.json does not know falls back to its own count.
  const u = makeBoard({ ...p(4), traits: [trait('DA_Mystery19', 5, 2, 3, 2)] }, L);
  assert.equal(u.id, 'DA_Graves19~DA_Mystery19.5');
  assert.deepEqual(u.unk, ['DA_Mystery19']);
});

test('boards one unit off a breakpoint land in one comp; floors and ranked apply', () => {
  const mk = (i, arc, place) => match(`KR_${i}`, [board([trait('DA_Arcanist19', arc, 2, 3, 2)], [unit(GRAVES, ['DA_HandOfJustice', 'DA_Quicksilver', 'DA_GiantSlayer']), unit('DA_Vi19')])], { region: 'kr' });
  // 6 matches x 8 boards at 4 units, 6 at 5 units: all one comp of 96 boards (TINY floor 5).
  const lines = [...Array.from({ length: 6 }, (_, i) => mk(i, 4)), ...Array.from({ length: 6 }, (_, i) => mk(100 + i, 5))];
  const s = setup(lines);
  const { changed, report } = run(s, { floors: { comp: 50, build: 30, option: 10 } });
  assert.equal(changed, true);
  const f = readOut(s.out, '16.24/kr/master.json');
  assert.equal(f.comps.length, 1);
  const c = f.comps[0];
  assert.equal(c.id, 'DA_Graves19~DA_Arcanist19.4');
  assert.equal(c.boards, 96);
  assert.equal(f.boards, 96);
  assert.equal(f.covered, 1);
  assert.equal(f.rankFloor, 50);
  assert.equal(c.ranked, true);
  assert.equal(c.avgPlace, 4.5);
  assert.equal(c.top1, 0.125);
  assert.equal(c.top4, 0.5);
  // With a higher comp floor the comp is hidden as small.
  const s2 = setup(lines);
  run(s2, { floors: { comp: 200, build: 30, option: 10 } });
  const f2 = readOut(s2.out, '16.24/kr/master.json');
  assert.equal(f2.comps.length, 0);
  assert.equal(f2.hidden.small, 1);
  assert.equal(report.regions.kr.comps, 1);
  // Ranked needs the share floor too: rankFloor = max(comp floor, 0.05% of boards).
  assert.equal(readOut(s.out, '16.24/kr/master.json').rankFloor, Math.max(50, Math.round(0.0005 * 96)));
});

test('ids set.json does not know go to unknownRows; an unknown carry hides the comp', () => {
  const items = ['DA_HandOfJustice', 'DA_Quicksilver', 'DA_GiantSlayer'];
  const known = (i) => match(`KR_${i}`, [board([trait('DA_Arcanist19', 4, 2, 3, 2)], [unit(GRAVES, items), unit('DA_Vi19', ['DA_Mystery_Item']), unit('DA_Ghost19')])]);
  const ghost = (i) => match(`KR_${100 + i}`, [board([trait('DA_Renegade19', 4, 2, 4, 2)], [unit('DA_Phantom19', items)])]);
  const s = setup([...Array.from({ length: 6 }, (_, i) => known(i)), ...Array.from({ length: 6 }, (_, i) => ghost(i))]);
  run(s, { floors: { comp: 10, build: 5, option: 2 } });
  const f = readOut(s.out, '16.24/kr/master.json');
  assert.equal(f.comps.length, 1);
  assert.deepEqual(f.comps[0].unknownRows, ['DA_Ghost19', 'DA_Mystery_Item']);
  assert.ok(!f.comps[0].keyUnits.some((k) => k.unit === 'DA_Ghost19'));
  assert.ok(!JSON.stringify(f.comps[0].unitItems).includes('Mystery'));
  assert.equal(f.hidden.unknownIds, 1);
  assert.ok(f.covered < 1);
});

test('games: wrong queue, type, result, the first day after a patch, and duplicates are left out', () => {
  const since = Date.parse('2026-12-10T00:00:00Z') / 1000;
  const b = board([trait('DA_Arcanist19', 4, 2, 3, 2)], [unit(GRAVES, ['DA_HandOfJustice'])]);
  const t = (h) => since * 1000 + h * 3600_000;
  const lines = [
    ...Array.from({ length: 6 }, (_, i) => match(`KR_${i}`, [b], { time: t(30 + i) })), // counts
    match('KR_q', [b], { time: t(30), extra: { queue_id: 1090 } }),
    match('KR_g', [b], { time: t(30), extra: { tft_game_type: 'pairs' } }),
    match('KR_r', [b], { time: t(30), extra: { endOfGameResult: 'Abandoned' } }),
    match('KR_e1', [b], { time: t(2) }), // within 24 h of the patch
    match('KR_e2', [b], { time: t(23) }),
    match('KR_0', [b], { time: t(31) }), // duplicate of KR_0
  ];
  const s = setup(lines, { since });
  const { report } = run(s);
  assert.deepEqual(
    { ...report.skipped },
    { queue: 1, gameType: 1, result: 1, patchStart: 2, duplicate: 1, malformed: 0, otherSet: 0 },
  );
  assert.equal(report.regions.kr.matches, 6);
  assert.equal(report.regions.kr.boards, 48);
  // First patch ever (since 0): nothing is left out for its start.
  const s0 = setup([match('KR_a', [b], { time: 1000 }), ...Array.from({ length: 5 }, (_, i) => match(`KR_${i}`, [b]))], { since: 0 });
  assert.equal(run(s0).report.regions.kr.matches, 6);
});

test('only complete, valid lobbies of the static set contribute to stats', (t) => {
  const b = board([], [unit(GRAVES)]);
  const badPlacement = match('KR_1', [b]);
  delete badPlacement.match.info.participants[0].placement;
  const badUnits = match('KR_2', [b]);
  badUnits.match.info.participants[0].units = [null];
  const badTime = match('KR_3', [b], { time: 'tomorrow' });
  const otherSet = match('KR_4', [b], { extra: { tft_set_number: set.set + 1 } });
  const otherSet2 = match('KR_5', [b], { extra: { tft_set_number: set.set + 1 } });
  const repaired = match('KR_1', [b]);
  const s = setup([badPlacement, badUnits, badTime, otherSet, otherSet2, repaired]);
  t.after(() => fs.rmSync(s.root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(s.store, 'raw', '16.24', 'kr', '000.ndjson.gz'), zlib.gzipSync('null\n'));
  const { report } = run(s, { minMatches: 1 });
  assert.equal(report.skipped.malformed, 4);
  assert.equal(report.skipped.otherSet, 2);
  assert.equal(report.skipped.duplicate, 0);
  assert.equal(report.regions.kr.boards, 8);
  const stats = readOut(s.out, '16.24/kr/master.stats.json');
  assert.equal(stats.set, set.set);
  assert.equal(stats.units[0].avgPlace, 4.5);
});

test('duplicate items count once per holder board and stay in three-item builds', (t) => {
  const item = 'DA_HandOfJustice';
  const b = board([], [unit(GRAVES, [item, item, item])]);
  const s = setup([match('KR_1', [b])]);
  t.after(() => fs.rmSync(s.root, { recursive: true, force: true }));
  run(s, { minMatches: 1 });
  const stats = readOut(s.out, '16.24/kr/master.stats.json');
  const tier = readOut(s.out, '16.24/kr/master.json');
  assert.deepEqual(stats.units[0].items[0], { item, share: 1, avgPlace: 4.5, n: 8 });
  assert.equal(stats.items[0].holders[0].n, 8);
  assert.equal(tier.comps[0].itemHolders[0].holders[0].boards, 8);
  assert.deepEqual(stats.units[0].builds[0].items, [item, item, item]);
  assert.equal(stats.estimates.itemsPerBoard, 3);
});

test('each Riot source publishes its own latest game date', (t) => {
  const b = board([], [unit(GRAVES)]);
  const s = setup([match('KR_1', [b]), match('NA1_1', [b], { region: 'na1', time: Date.UTC(2026, 11, 11) })]);
  t.after(() => fs.rmSync(s.root, { recursive: true, force: true }));
  run(s, { minMatches: 1 });
  const { sources } = readOut(s.out, 'index.json').patches[0];
  for (const [slug, date] of [['kr', '2026-12-10'], ['na', '2026-12-11'], ['riot', '2026-12-11']]) {
    assert.equal(sources[slug].statDate, date);
    assert.equal(readOut(s.out, sources[slug].tiers.master.file).statDate, date);
    assert.equal(readOut(s.out, sources[slug].tiers.master.stats.file).statDate, date);
  }
});

test('regions: kr, euw, na and the combined riot; a small region is not published', () => {
  const lines = fixtureLines();
  const s = setup(lines);
  const { report } = run(s, { minMatches: 5 });
  assert.deepEqual(Object.keys(report.regions).sort(), ['euw', 'kr', 'na', 'riot']);
  for (const [slug, region] of [['kr', 'KR'], ['euw', 'EUW'], ['na', 'NA'], ['riot', 'KR+EUW+NA']]) {
    const f = readOut(s.out, `16.24/${slug}/master.json`);
    assert.equal(f.region, region);
    assert.equal(f.source, 'riot');
    assert.equal(f.tier, 'master');
    assert.equal(f.queue, 1100);
    assert.equal(f.set, 19);
    assert.equal(f.window, 'patch');
    assert.equal(f.boardsEstimated, false);
    assert.equal(f.bracketBasis, 'found through Master+ ladder players at collection time');
    assert.deepEqual(f.floors, TINY);
    assert.equal(f.ddVersion, '16.24.1');
  }
  const all = readOut(s.out, '16.24/riot/master.json');
  const parts = ['kr', 'euw', 'na'].map((r) => readOut(s.out, `16.24/${r}/master.json`).boards);
  assert.equal(all.boards, parts.reduce((a, b) => a + b, 0));
  // Boards are exact: eight per match.
  assert.equal(readOut(s.out, '16.24/kr/master.json').boards, 8 * 20);
  // Under the default minimum no region of 20 matches is published.
  const s2 = setup(lines);
  const r2 = buildRiot({ store: s2.store, out: s2.out, floors: TINY });
  assert.equal(MIN_MATCHES, 50);
  assert.deepEqual(r2.report.regions, {});
  assert.ok(!fs.existsSync(path.join(s2.out, '16.24', 'kr')));
  assert.deepEqual(Object.keys(readOut(s2.out, 'index.json').patches[0].sources), ['cn']);
});

test('index: Riot entries are added, sources.cn is untouched', () => {
  const s = setup(fixtureLines(), { prevPatch: '16.23' });
  const before = readOut(s.out, 'index.json');
  run(s);
  const after = readOut(s.out, 'index.json');
  assert.deepEqual(after.patches[0].sources.cn, before.patches[0].sources.cn);
  assert.deepEqual(Object.keys(after.patches[0].sources), ['cn', 'kr', 'euw', 'na', 'riot']);
  const kr = after.patches[0].sources.kr;
  assert.equal(kr.source, 'riot');
  assert.equal(kr.matches, 20);
  assert.equal(kr.bracketBasis, 'found through Master+ ladder players at collection time');
  assert.match(kr.statDate, /^\d{4}-\d{2}-\d{2}$/);
  const t = kr.tiers.master;
  const f = readOut(s.out, t.file);
  assert.equal(t.file, '16.24/kr/master.json');
  assert.deepEqual(
    { boards: t.boards, comps: t.comps, ranked: t.ranked, rankFloor: t.rankFloor },
    { boards: f.boards, comps: f.comps.length, ranked: f.comps.filter((c) => c.ranked).length, rankFloor: f.rankFloor },
  );
  const st = readOut(s.out, t.stats.file);
  assert.deepEqual(t.stats, { file: '16.24/kr/master.stats.json', units: st.units.length, items: st.items.length, traits: st.traits.length, augments: 0 });
  assert.deepEqual(after.patches[1].sources.cn, before.patches[1].sources.cn);
});

test('a CN publish keeps validated Riot snapshots and visibility flags when aggregation is skipped or fails', (t) => {
  const first = setup(fixtureLines());
  t.after(() => fs.rmSync(first.root, { recursive: true, force: true }));
  const riotAt = '2026-12-13T01:00:00.000Z';
  writeCn(first.out, null, riotAt);
  run(first, { now: riotAt });
  const priorIndex = readOut(first.out, 'index.json');
  const sources = priorIndex.patches[0].sources;
  priorIndex.flags = { riotRegions: false, ref: false };
  sources.euw.tiers.master.stats.file = '16.24/euw/private.json';
  const na = path.join(first.out, '16.24', 'na');
  fs.renameSync(na, path.join(first.root, 'linked-na'));
  fs.symlinkSync(path.join(first.root, 'linked-na'), na, 'junction');
  fs.copyFileSync(path.join(first.out, '16.24/euw/master.stats.json'), path.join(first.out, '16.24/euw/private.json'));
  fs.writeFileSync(path.join(first.out, '16.24/kr/private.json'), '{}');
  fs.writeFileSync(path.join(first.out, 'index.json'), JSON.stringify(priorIndex));

  const cnAt = '2026-12-14T01:00:00.000Z';
  const out = path.join(first.root, 'next');
  const { changed, index } = writeCn(out, first.out, cnAt);
  assert.equal(changed, true);
  assert.equal(index.updatedAt, cnAt);
  assert.equal(index.patches[0].sources.cn.fetchedAt, cnAt);
  assert.deepEqual(index.flags, priorIndex.flags);
  assert.deepEqual(Object.keys(index.patches[0].sources), ['cn', 'kr', 'riot']);
  for (const region of ['kr', 'riot']) {
    const source = index.patches[0].sources[region];
    assert.deepEqual(source, sources[region]);
    for (const file of [source.tiers.master.file, source.tiers.master.stats.file]) {
      assert.deepEqual(fs.readFileSync(path.join(out, file)), fs.readFileSync(path.join(first.out, file)));
    }
  }
  assert.equal(fs.existsSync(path.join(out, '16.24/kr/private.json')), false);
  assert.equal(fs.existsSync(path.join(out, '16.24/euw')), false);
  assert.equal(fs.existsSync(path.join(out, '16.24/na')), false);
  assert.equal(run({ store: path.join(first.root, 'missing'), out }).changed, false);
  fs.writeFileSync(path.join(first.store, 'raw', '16.24', 'kr', '000.ndjson.gz'), 'invalid gzip');
  assert.throws(() => run({ store: first.store, out }), { code: 'Z_DATA_ERROR' });
  assert.deepEqual(readOut(out, 'index.json'), index);
});

test('the previous patch keeps its Riot entries from the branch when its files are carried over', (t) => {
  const s1 = setup(fixtureLines());
  t.after(() => fs.rmSync(s1.root, { recursive: true, force: true }));
  writeCn(s1.out, null, '2026-12-13T01:00:00.000Z');
  run(s1);
  // A later run: current patch 16.25 (no raw data), the branch (prev) is the first run's output.
  const out = path.join(s1.root, 'next');
  writeCn(out, s1.out, '2026-12-14T01:00:00.000Z', '16.25');
  const { changed } = run({ store: s1.store, out });
  assert.equal(changed, false);
  const idx = readOut(out, 'index.json');
  assert.deepEqual(Object.keys(idx.patches[0].sources), ['cn']);
  assert.deepEqual(Object.keys(idx.patches[1].sources), ['cn', 'kr', 'euw', 'na', 'riot']);
});

test('unchanged or missing sources keep their previous timestamps while updated stats are replaced', (t) => {
  const s = setup(fixtureLines());
  t.after(() => fs.rmSync(s.root, { recursive: true, force: true }));
  const firstAt = '2026-12-13T01:00:00.000Z';
  const nextAt = '2026-12-13T07:00:00.000Z';
  writeCn(s.out, null, firstAt);
  run(s, { now: firstAt });
  const again = (lines) => {
    const next = setup(lines);
    t.after(() => fs.rmSync(next.root, { recursive: true, force: true }));
    writeCn(next.out, s.out, nextAt);
    const { changed } = run(next, { now: nextAt });
    return { changed, sources: readOut(next.out, 'index.json').patches[0].sources };
  };
  const same = again(fixtureLines());
  assert.equal(same.changed, false);
  assert.equal(same.sources.riot.fetchedAt, firstAt);
  const partial = again(fixtureLines().filter((l) => l.region !== 'na1'));
  assert.equal(partial.changed, true);
  assert.equal(partial.sources.na.fetchedAt, firstAt);
  assert.equal(partial.sources.riot.fetchedAt, nextAt);
  assert.equal(again(fixtureLines().slice(2)).changed, true);
});

test('nothing for the current patch: writes nothing, changed false', () => {
  const s = setup(fixtureLines(), { patch: '16.23' });
  fs.mkdirSync(path.join(s.out, '16.24'), { recursive: true });
  fs.writeFileSync(path.join(s.out, '16.24', 'set.json'), JSON.stringify(set));
  const idx = readOut(s.out, 'index.json');
  idx.current = '16.24';
  idx.patches[0].patch = '16.24';
  fs.writeFileSync(path.join(s.out, 'index.json'), JSON.stringify(idx));
  const logs = [];
  const r = buildRiot({ store: s.store, out: s.out, floors: TINY, minMatches: 5, log: (m) => logs.push(m) });
  assert.equal(r.changed, false);
  assert.match(logs.join('\n'), /no raw data/);
  assert.ok(!fs.existsSync(path.join(s.out, '16.24', 'kr')));
});

test('published files hold no puuid, name, companion or match id', () => {
  const s = setup(fixtureLines());
  run(s);
  for (const slug of ['kr', 'euw', 'na', 'riot']) {
    for (const n of ['master.json', 'master.stats.json']) {
      const text = fs.readFileSync(path.join(s.out, '16.24', slug, n), 'utf8');
      assert.ok(!/"p[1-8]"/.test(text), `${slug}/${n}`);
      assert.ok(!/puuid|riotId|companion|missions|match_id|matchId|gameId/i.test(text), `${slug}/${n}`);
      assert.ok(!/(KR|EUW1|NA1)_\d/.test(text), `${slug}/${n}`);
    }
  }
});

test('a comp has every TftComp field (src/lib/tft.ts), the file every TftTierData field', () => {
  const ts = fs.readFileSync(new URL('../../src/lib/tft.ts', import.meta.url), 'utf8');
  const body = (name) => ts.match(new RegExp(`export type ${name} = \\{([\\s\\S]*?)\\n\\};`))[1];
  const required = (name) =>
    [...body(name).matchAll(/^ {2}(\w+)(\??):/gm)].filter((m) => !m[2]).map((m) => m[1]);
  const compKeys = required('TftComp');
  assert.ok(compKeys.includes('unknownRows') && compKeys.includes('ranked') && compKeys.length > 15);
  const s = setup(fixtureLines());
  run(s, { floors: { comp: 3, build: 2, option: 2 } });
  const f = readOut(s.out, '16.24/riot/master.json');
  assert.ok(f.comps.length > 0);
  for (const k of required('TftTierData')) assert.ok(k in f, `tier file: ${k}`);
  for (const c of f.comps) {
    for (const k of compKeys) assert.ok(k in c, `comp ${c.id}: ${k}`);
    for (const t of c.traits) assert.deepEqual(Object.keys(t), ['id', 'count', 'breakpoint', 'step', 'steps']);
    for (const b of c.builds) for (const k of ['core', 'flex', 'minorTraits', 'carryItems', 'boards', 'avgPlace', 'ci95', 'top1', 'top4', 'components']) assert.ok(k in b, `build: ${k}`);
    for (const k of c.keyUnits) for (const key of ['unit', 'share', 'stars', 'items', 'avgPlace', 'top4']) assert.ok(key in k);
    assert.deepEqual(c.augments, []);
    assert.ok(c.id.startsWith(`${c.carry}~`));
  }
  assert.ok(f.comps.some((c) => c.builds.length), 'some comp has builds');
  const stats = readOut(s.out, '16.24/riot/master.stats.json');
  for (const k of required('TftStats')) assert.ok(k in stats, `stats file: ${k}`);
  for (const u of stats.units) for (const k of required('TftUnitStat')) assert.ok(k in u, `unit stat: ${k}`);
  for (const i of stats.items) for (const k of required('TftItemStat')) assert.ok(k in i, `item stat: ${k}`);
  for (const t of stats.traits) for (const k of required('TftTraitStat')) assert.ok(k in t, `trait stat: ${k}`);
});

test('numbers are exact: boards, shares and rates add up', () => {
  const s = setup(fixtureLines());
  run(s, { floors: { comp: 3, build: 2, option: 2 } });
  const f = readOut(s.out, '16.24/kr/master.json');
  const st = readOut(s.out, '16.24/kr/master.stats.json');
  assert.equal(st.boards, f.boards);
  assert.equal(st.rateKinds['units.playRate'], 'boards');
  assert.ok(st.estimates.unitsPerBoard > 5 && st.estimates.unitsPerBoard < 12);
  assert.ok(st.estimates.itemsPerBoard > 0);
  for (const u of st.units) assert.equal(u.playRate, Math.round((u.boards / st.boards) * 1e6) / 1e6);
  for (const c of f.comps) {
    assert.equal(c.levels.reduce((n, l) => n + l.boards, 0), c.boards);
    assert.ok(c.avgPlace >= 1 && c.avgPlace <= 8);
    assert.ok(c.top1 <= c.top4);
  }
  assert.ok(f.comps.reduce((n, c) => n + c.boards, 0) <= f.boards);
  // The mean place of all boards is 4.5 by construction.
  const mean = st.units.reduce((a, u) => a + u.avgPlace * u.boards, 0) / st.units.reduce((a, u) => a + u.boards, 0);
  assert.ok(Math.abs(mean - 4.5) < 0.5);
  void FLOORS;
});
