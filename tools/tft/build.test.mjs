// The build from saved Tencent data (fixtures/cn): what gets published, and what stops a run.
// Covers old patches, missing ids, small samples and API failures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCn, collectCn, writeBranch, BuildError, FLOORS, KEY_UNIT_MIN_SHARE, components, ci95 } from './build.mjs';
import { fitPatchDays, mergeHistory, buildDays, nextDay, ITEMS_PER_BOARD, HISTORY_DAYS } from './stats.mjs';
import { recipes } from './cn.mjs';

const fixture = () => JSON.parse(fs.readFileSync(new URL('./fixtures/cn/raw.json', import.meta.url), 'utf8'));
const dd = JSON.parse(fs.readFileSync(new URL('./fixtures/cn/dd.json', import.meta.url), 'utf8'));
const allComps = (files) => Object.values(files).flatMap((f) => f.comps);

test('publishes every saved comp with Data Dragon ids and its sample', () => {
  const { header, files } = buildCn(fixture(), dd);
  assert.equal(header.patch, '16.24');
  assert.equal(header.ddVersion, dd.version);
  assert.match(header.statDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(Object.keys(files).sort(), ['all', 'master']);
  const ids = { champs: new Set(dd.champs), traits: new Set(dd.traits), items: new Set(dd.items), augments: new Set(dd.augments) };
  for (const c of allComps(files)) {
    assert.ok(ids.champs.has(c.carry), c.carry);
    for (const t of c.traits) assert.ok(ids.traits.has(t.id), t.id);
    assert.ok(c.boards >= FLOORS.comp);
    assert.equal(c.ci95, ci95(c.boards));
    assert.ok(c.avgPlace >= 1 && c.avgPlace <= 8);
    for (const b of c.builds) {
      assert.ok(b.boards >= FLOORS.build, 'build under the floor');
      for (const u of [...b.core, ...b.flex]) assert.ok(ids.champs.has(u), u);
      for (const i of b.carryItems) assert.ok(ids.items.has(i), i);
    }
    for (const a of c.augments) {
      assert.ok(a.boards >= FLOORS.option);
      assert.ok(ids.augments.has(a.id), a.id);
    }
    for (const u of c.unitItems) for (const i of u.items) assert.ok(i.boards >= FLOORS.option);
  }
});

test('comp numbers come from the comp detail, not from summing board rows', () => {
  const raw = fixture();
  const { files } = buildCn(raw, dd);
  const g = raw.tiers.all.list.main_traits_data[0];
  const levels = raw.tiers.all.details[0].detail.level_data;
  const c = files.all.comps.find((x) => x.boards === levels.reduce((n, l) => n + +l.info.use_num, 0));
  assert.ok(c, 'comp with the detail total');
  assert.equal(c.levels.length, levels.length);
  assert.ok(c.id.startsWith(`${c.carry}~`));
  assert.ok(g.info.list.length >= c.builds.length);
});

test('ranked comps come first; comps under the rank floor are listed but not ranked', () => {
  const raw = fixture();
  const { files } = buildCn(raw, dd, { floors: { ...FLOORS, comp: 150 } });
  const f = files.master;
  // Master+ has 23488 boards: the floor is the larger of 150 and 0.05% of them.
  assert.equal(f.rankFloor, Math.max(150, Math.round(0.0005 * f.boards)));
  for (const t of Object.values(files)) {
    const firstUnranked = t.comps.findIndex((c) => !c.ranked);
    if (firstUnranked >= 0) assert.ok(t.comps.slice(firstUnranked).every((c) => !c.ranked));
    for (const c of t.comps) assert.equal(c.ranked, c.boards >= t.rankFloor);
  }
});

test('small samples: comps under the floor are hidden and counted, never published', () => {
  const { files } = buildCn(fixture(), dd, { floors: { comp: 10_000_000, build: 150, option: 30 } });
  for (const f of Object.values(files)) {
    assert.equal(f.comps.length, 0);
    assert.ok(f.hidden.small > 0);
  }
});

test('small samples: builds and options under their floors are left out', () => {
  const { files } = buildCn(fixture(), dd, { floors: { comp: 150, build: 1_000_000, option: 1_000_000 } });
  for (const c of allComps(files)) {
    assert.equal(c.builds.length, 0);
    assert.ok(c.hiddenBuilds > 0);
    assert.equal(c.augments.length, 0);
    assert.equal(c.unitItems.length, 0);
  }
});

test('old patch: Tencent on another patch than Data Dragon is not published', () => {
  const raw = fixture();
  raw.static.version = '16.23';
  assert.throws(() => buildCn(raw, dd), BuildError);
});

test('old patch: a comp list from an older patch is not published', () => {
  const raw = fixture();
  raw.tiers.all.list.period = '16.23';
  assert.throws(() => buildCn(raw, dd), (e) => e instanceof BuildError && /16.23/.test(e.message));
});

test('old patch: details from another patch are left out, and too many stop the run', () => {
  const raw = fixture();
  raw.tiers.all.details[0].detail.period = '16.23';
  assert.throws(() => buildCn(raw, dd), BuildError);
  const { files } = buildCn(raw, dd, { maxDropped: 0.5 });
  assert.equal(files.all.hidden.otherPatch, 1);
  assert.equal(files.all.comps.length, raw.tiers.all.list.main_traits_data.length - 1);
});

test('missing ids: a comp whose carry is unknown is dropped and counted; one id past 25% stops the run', () => {
  const raw = fixture();
  const groups = raw.tiers.all.list.main_traits_data;
  groups[1].info.main_c_chess_id = '999999';
  const { files, report } = buildCn(raw, dd, { maxDropped: 0.5 });
  assert.equal(files.all.hidden.unknownIds, 1);
  assert.deepEqual(report.tiers.all.unknown, ['unit 999999']);
  groups[2].info.main_c_chess_id = '999999';
  assert.throws(() => buildCn(raw, dd), (e) => e instanceof BuildError && /unit 999999/.test(e.message));
});

/** The fixture with 20 comps for all ranks (its own ones repeated), the first of them with these carries. */
const twenty = (carries) => {
  const raw = fixture();
  const t = raw.tiers.all;
  const repeat = (list) => Array.from({ length: 20 }, (_, i) => structuredClone(list[i % list.length]));
  t.list.main_traits_data = repeat(t.list.main_traits_data);
  t.details = repeat(t.details);
  carries.forEach((id, i) => { t.list.main_traits_data[i].info.main_c_chess_id = id; });
  return raw;
};

test('missing ids: one unknown id over up to 25% of the comps does not stop the run', () => {
  const lines = [];
  const { files } = buildCn(twenty(Array(5).fill('999999')), dd, { log: (l) => lines.push(l) });
  assert.equal(files.all.comps.length, 15);
  assert.equal(files.all.hidden.unknownIds, 5);
  assert.deepEqual(lines, ['::warning::all: 5 of 20 comps left out for one unknown id: unit 999999']);
  assert.throws(() => buildCn(twenty(Array(6).fill('999999')), dd), (e) => e instanceof BuildError && /6 of 20 comps lost/.test(e.message));
});

test('missing ids: beside the most common unknown id, more than 10% lost stops the run', () => {
  // 4 of 20 lost, under 25%: 3 are not the most common id's.
  assert.throws(() => buildCn(twenty(['999991', '999992', '999993', '999994']), dd), (e) => e instanceof BuildError && /4 of 20 comps lost/.test(e.message));
  const { files } = buildCn(twenty(['999991', '999991', '999992', '999993']), dd);
  assert.equal(files.all.hidden.unknownIds, 4);
});

test('missing ids: failed and other-patch comps are not excused by the most common unknown id', () => {
  const raw = twenty(['999991']);
  for (const i of [1, 2, 3]) raw.tiers.all.details[i] = { error: 'HTTP 502' };
  assert.throws(() => buildCn(raw, dd), (e) => e instanceof BuildError && /failed 3/.test(e.message));
});

test('renamed unit: Tencent spelling a unit differently changes nothing published', () => {
  const raw = fixture();
  const before = buildCn(raw, dd);
  // Everywhere Tencent names the unit: its static data and its rankings.
  const renamed = JSON.parse(JSON.stringify(raw).replaceAll('"DA_19_Ahri"', '"DA_Ahri19"'));
  const lines = [];
  const after = buildCn(renamed, dd, { log: (l) => lines.push(l) });
  for (const k of ['files', 'stats', 'set', 'days']) assert.deepEqual(after[k], before[k], k);
  assert.ok(after.files.master.comps.some((c) => c.carry === 'DA_19_Ahri'));
  assert.ok(after.stats.all.units.some((u) => u.unit === 'DA_19_Ahri'));
  assert.equal(after.files.master.hidden.unknownIds, 0);
  assert.deepEqual(after.report.repairs, [{ id: '100572', from: 'DA_Ahri19', to: 'DA_19_Ahri' }]);
  assert.deepEqual(lines, ['::warning::Tencent unit 100572 is named DA_Ahri19; using DA_19_Ahri']);
});

test('missing ids: an unknown augment drops only that row', () => {
  const raw = fixture();
  const d = raw.tiers.all.details.find((x) => x.detail.augment_data?.length);
  const n = d.detail.augment_data.length;
  d.detail.augment_data[0].rune_id = 'DA_NotInDataDragon';
  d.detail.augment_data[0].info.use_num = '99999';
  const { files, report } = buildCn(raw, dd);
  assert.equal(files.all.comps.length, raw.tiers.all.list.main_traits_data.length);
  assert.ok(report.tiers.all.unknownRows.includes('augment DA_NotInDataDragon'));
  assert.ok(allComps(files).every((c) => c.augments.every((a) => a.id !== 'DA_NotInDataDragon')));
  assert.ok(n > 0);
});

test('missing data: an empty comp list for all ranks stops the run', () => {
  const raw = fixture();
  raw.tiers.all.list.main_traits_data = [];
  raw.tiers.all.details = [];
  assert.throws(() => buildCn(raw, dd), (e) => e instanceof BuildError && /no comps/.test(e.message));
});

function client(raw, { failDetail = () => false, failComps = false, failPositions = false, failUnits = false, failRanking = () => false } = {}) {
  const tierOf = (part) => ({ 255: 'all', 0: 'master' })[part];
  const byKey = new Map();
  for (const [name, t] of Object.entries(raw.tiers)) t.details.forEach((d) => byKey.set(`${name}|${JSON.stringify(d.params)}`, d));
  return {
    staticData: async () => raw.static,
    comps: async ({ tier, window }) => {
      if (window === 'd') return raw.tiers[tierOf(tier)]?.rankings?.compsDay || { main_traits_data: [] };
      if (failComps) throw new Error('HTTP 502');
      return raw.tiers[tierOf(tier)]?.list || { period: raw.static.version, main_traits_data: [] };
    },
    units: async ({ tier, cost, window }) => {
      if (failRanking('units', cost, window)) throw new Error('HTTP 500');
      const rk = raw.tiers[tierOf(tier)]?.rankings;
      return (window === 'd' ? rk?.unitDays : rk?.units)?.[cost] || { details: [] };
    },
    items: async ({ tier }) => {
      if (failRanking('items')) throw new Error('HTTP 500');
      return raw.tiers[tierOf(tier)]?.rankings?.items || { details: [] };
    },
    compDetail: async (params) => {
      if (failDetail(params)) throw new Error('HTTP 502');
      return byKey.get(`${tierOf(params.tier_part)}|${JSON.stringify(params)}`).detail;
    },
    compPositions: async (params) => {
      if (failPositions) throw new Error('HTTP 503');
      return byKey.get(`${tierOf(params.tier_part)}|${JSON.stringify(params)}`).positions.data;
    },
    compUnits: async (params) => {
      if (failUnits) throw new Error('HTTP 504');
      return byKey.get(`${tierOf(params.tier_part)}|${JSON.stringify(params)}`).units.data;
    },
    compByLevel: async (params) => byKey.get(`all|${JSON.stringify(params)}`)?.byLevel || { level_change_lineup_data: [] },
  };
}

test('API failures: a failed comp list fails the whole run', async () => {
  await assert.rejects(collectCn(client(fixture(), { failComps: true })), /502/);
});

test('API failures: a failed comp detail leaves that comp out, too many stop the run', async () => {
  const raw = fixture();
  const first = raw.tiers.all.details[0].params;
  const collected = await collectCn(client(raw, { failDetail: (p) => JSON.stringify(p) === JSON.stringify(first) }));
  assert.match(collected.tiers.all.details[0].error, /502/);
  assert.throws(() => buildCn(collected, dd), BuildError);
  const { files } = buildCn(collected, dd, { maxDropped: 0.5 });
  assert.equal(files.all.hidden.failed, 1);
  assert.equal(files.all.comps.length, raw.tiers.all.list.main_traits_data.length - 1);
});

test('full build components: counts per component, carry ones marked core', () => {
  const r = recipes(fixture().static);
  const c = components(['DA_Bloodthirster', 'DA_SpearOfShojin'], ['DA_SpearOfShojin', 'DA_Artifact_Dawncore'], r);
  const byId = Object.fromEntries(c.list.map((x) => [x.id, x]));
  const parts = (item) => r.get(item);
  const expected = {};
  for (const i of ['DA_Bloodthirster', 'DA_SpearOfShojin', 'DA_SpearOfShojin']) for (const p of parts(i)) expected[p] = (expected[p] || 0) + 1;
  for (const [id, n] of Object.entries(expected)) assert.equal(byId[id].count, n, id);
  for (const p of [...parts('DA_Bloodthirster'), ...parts('DA_SpearOfShojin')]) assert.equal(byId[p].core, true, p);
  assert.deepEqual(c.notCrafted, ['DA_Artifact_Dawncore']);
});

test('branch: keeps two patches, writes one file per tier, and says when nothing changed', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tft-'));
  const prev = path.join(tmp, 'prev');
  for (const p of ['16.22', '16.23']) {
    fs.mkdirSync(path.join(prev, p, 'cn'), { recursive: true });
    fs.writeFileSync(path.join(prev, p, 'cn', 'all.json'), JSON.stringify({ tier: 'all', patch: p, set: 19, statDate: '2026-11-30', fetchedAt: '2026-11-30T00:00:00Z', boards: 1, comps: [] }));
  }
  const { header, files } = buildCn(fixture(), dd);
  const out1 = path.join(tmp, 'out1');
  const first = writeBranch(out1, prev, header, files, Date.parse(header.fetchedAt));
  assert.equal(first.changed, true);
  assert.deepEqual(fs.readdirSync(out1).filter((d) => /^\d/.test(d)).sort(), ['16.23', '16.24']);
  assert.ok(fs.existsSync(path.join(out1, '16.24', 'cn', 'master.json')));
  const index = JSON.parse(fs.readFileSync(path.join(out1, 'index.json'), 'utf8'));
  assert.equal(index.current, '16.24');
  assert.deepEqual(index.patches.map((p) => p.patch), ['16.24', '16.23']);
  assert.equal(index.patches[0].sources.cn.tiers.all.file, '16.24/cn/all.json');

  // The same data an hour later: nothing to commit. A day later: commit, so the app sees the job is alive.
  const again = { ...header, fetchedAt: new Date(Date.parse(header.fetchedAt) + 3600e3).toISOString() };
  const later = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, { ...f, fetchedAt: again.fetchedAt }]));
  assert.equal(writeBranch(path.join(tmp, 'out2'), out1, again, later, Date.parse(again.fetchedAt)).changed, false);
  assert.equal(writeBranch(path.join(tmp, 'out3'), out1, again, later, Date.parse(header.fetchedAt) + 30 * 3600e3).changed, true);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// Positions and per-unit stats (milestone 1c).
const withPositions = (raw) => raw.tiers.all.details.findIndex((d) => d.positions?.data?.content_pos_data?.length);

test('positions: mapped to row (1 = front) and col, floored, at most 5 per unit, sorted by share', () => {
  const raw = fixture();
  const i = withPositions(raw);
  assert.ok(i >= 0, 'fixture has a comp with positions');
  const { files } = buildCn(raw, dd);
  const withPos = files.all.comps.filter((c) => c.positions);
  assert.ok(withPos.length >= 1);
  for (const c of withPos) {
    assert.equal(c.positions.rateKind, 'unknown');
    assert.ok(c.positions.units.length > 0);
    for (const u of c.positions.units) {
      assert.ok(u.hexes.length >= 1 && u.hexes.length <= 5);
      const shares = u.hexes.map((h) => h.share);
      assert.deepEqual(shares, [...shares].sort((a, b) => b - a));
      for (const h of u.hexes) {
        assert.ok(h.row >= 1 && h.row <= 4 && h.col >= 1 && h.col <= 7);
        assert.ok(h.share * c.boards >= FLOORS.option - 1, 'hex under the floor');
      }
    }
  }
  // Tencent y=1 is the back row, y=4 the front: row = 5 - y, col = x.
  const d = raw.tiers.all.details[i];
  const g = raw.tiers.all.list.main_traits_data[i];
  const carryId = g.info.main_c_chess_id;
  const carryName = raw.static.chess.data.find((u) => u.chessId === carryId).hero_EN_name;
  const c = files.all.comps.find((x) => x.carry === carryName && x.positions);
  const src = d.positions.data.content_pos_data.find((u) => u.chess_id === carryId).position_data[0];
  const out = c.positions.units.find((u) => u.unit === carryName).hexes;
  assert.ok(out.some((h) => h.row === 5 - +src.position.y && h.col === +src.position.x));
});

test('positions: a comp without positions is still published, without the field', () => {
  const raw = fixture();
  const none = raw.tiers.all.details.findIndex((d) => !d.positions?.data?.content_pos_data?.length);
  assert.ok(none >= 0, 'fixture has a comp without positions');
  const { files } = buildCn(raw, dd);
  assert.equal(files.all.comps.length, raw.tiers.all.list.main_traits_data.length);
  assert.ok(files.all.comps.some((c) => !('positions' in c)));
  assert.ok(files.all.comps.some((c) => c.positions));
});

test('positions: hexes under the option floor are left out, and a unit or comp left empty is dropped', () => {
  const { files } = buildCn(fixture(), dd, { floors: { ...FLOORS, option: 1_000_000 } });
  assert.ok(allComps(files).every((c) => !('positions' in c)));
});

test('positions: an unknown unit id in a position row drops that unit and is counted', () => {
  const raw = fixture();
  const i = withPositions(raw);
  raw.tiers.all.details[i].positions.data.content_pos_data[0].chess_id = '999998';
  const { files, report } = buildCn(raw, dd);
  assert.ok(report.tiers.all.unknownRows.includes('unit 999998'));
  assert.equal(files.all.comps.length, raw.tiers.all.list.main_traits_data.length);
  for (const c of allComps(files)) for (const u of c.positions?.units || []) assert.ok(dd.champs.includes(u.unit));
});

test('key units: tft_lineup_key_chess replaces the detail\'s key units and adds top 1 and change', () => {
  const raw = fixture();
  const { files } = buildCn(raw, dd);
  const d = raw.tiers.all.details[1];
  const src = d.units.data.key_champion_data;
  const carryName = raw.static.chess.data.find((u) => u.chessId === raw.tiers.all.list.main_traits_data[1].info.main_c_chess_id).hero_EN_name;
  const c = files.all.comps.find((x) => x.carry === carryName);
  assert.ok(c.keyUnits.length > d.detail.key_champion_data.length, 'more units than the detail lists');
  assert.ok(c.keyUnits.length <= src.length);
  for (const k of c.keyUnits) {
    assert.deepEqual(Object.keys(k), ['unit', 'share', 'stars', 'items', 'avgPlace', 'top1', 'top4', 'change']);
    assert.equal(k.stars.length, 1);
    assert.ok(k.share * c.boards >= FLOORS.option);
  }
  const first = src[0];
  assert.equal(c.keyUnits[0].change, Math.round(+first.info.avg_rank_cycle * 100) / 100);
  assert.equal(c.keyUnits[0].top1, Math.round(+first.info.top_1_rate * 1000) / 1000);
});

test('key units: an unknown unit id is dropped and counted; without key_chess data the detail\'s key units stay', () => {
  const raw = fixture();
  raw.tiers.all.details[1].units.data.key_champion_data[3].chess_id = '999997';
  const { files, report } = buildCn(raw, dd);
  assert.ok(report.tiers.all.unknownRows.includes('unit 999997'));
  assert.ok(allComps(files).every((c) => c.keyUnits.every((k) => dd.champs.includes(k.unit))));

  const old = fixture();
  old.tiers.all.details[1].units = { params: {}, error: 'HTTP 504' };
  const { files: f2 } = buildCn(old, dd);
  const c = f2.all.comps.find((x) => x.keyUnits.length && x.keyUnits[0].stars.length === 3);
  assert.ok(c, 'a comp kept the detail key units');
  assert.ok(!('top1' in c.keyUnits[0]));
});

test('API failures: a failed positions or key units call is recorded and that part left out, the comp stays', async () => {
  const raw = fixture();
  const n = raw.tiers.all.list.main_traits_data.length;
  const noPos = await collectCn(client(raw, { failPositions: true }));
  assert.match(noPos.tiers.all.details[1].positions.error, /503/);
  const a = buildCn(noPos, dd);
  assert.equal(a.files.all.comps.length, n);
  assert.ok(allComps(a.files).every((c) => !('positions' in c)));
  assert.ok(allComps(a.files).every((c) => c.keyUnits.length > 0 && c.keyUnits.length <= 20));

  const noUnits = await collectCn(client(raw, { failUnits: true }));
  assert.match(noUnits.tiers.all.details[1].units.error, /504/);
  const b = buildCn(noUnits, dd);
  assert.equal(b.files.all.comps.length, n);
  assert.ok(b.files.all.comps.some((c) => c.positions));
  assert.ok(allComps(b.files).every((c) => c.keyUnits.every((k) => !('top1' in k))));
});

// Transition boards by level, and the key unit share floor.
const nameOf = (raw, id) => raw.static.chess.data.find((u) => u.chessId === id).hero_EN_name;
const compFor = (raw, files, i) => files.all.comps.find((c) => c.carry === nameOf(raw, raw.tiers.all.list.main_traits_data[i].info.main_c_chess_id) && c.boards === raw.tiers.all.details[i].detail.level_data.reduce((n, l) => n + +l.info.use_num, 0));

test('transitions: top 3 boards per level 3-10, units mapped, added and dropped against the level before, floored', () => {
  const raw = fixture();
  const i = withPositions(raw);
  const { files } = buildCn(raw, dd);
  const c = compFor(raw, files, i);
  assert.ok(c.transitions.length > 0);
  assert.equal(c.transitionsRateKind, 'unknown');
  const levels = c.transitions.map((t) => t.level);
  assert.deepEqual(levels, [...levels].sort((a, b) => a - b));
  const src = raw.tiers.all.details[i].positions.data.excessive_content_data_top5;
  for (const t of c.transitions) {
    assert.ok(t.level >= 3 && t.level <= 10);
    assert.ok(t.boards.length >= 1 && t.boards.length <= 3);
    const shares = t.boards.map((b) => b.share);
    assert.deepEqual(shares, [...shares].sort((a, b) => b - a));
    for (const b of t.boards) {
      assert.ok(b.n >= FLOORS.option, 'board under the floor');
      assert.ok(Math.abs(b.n - b.share * c.boards) <= 0.0005 * c.boards + 1, 'n is share * comp boards');
      for (const u of [...b.units, ...b.added, ...b.dropped]) assert.ok(dd.champs.includes(u), u);
      for (const u of b.added) assert.ok(b.units.includes(u));
      for (const u of b.dropped) assert.ok(!b.units.includes(u));
    }
  }
  // Level 3 has nothing before it: everything is added. Later levels differ from the level before's top board.
  const first = c.transitions[0];
  assert.equal(first.boards[0].added.length, first.boards[0].units.length);
  assert.deepEqual(first.boards[0].dropped, []);
  const lvls = src.map((g) => +g.degree).sort((a, b) => a - b);
  assert.ok(c.transitions.every((t) => lvls.includes(t.level)));
});

test('transitions: boards under the option floor are left out, and a comp without any has no field', () => {
  const { files } = buildCn(fixture(), dd, { floors: { ...FLOORS, option: 1_000_000 } });
  assert.ok(allComps(files).every((c) => !('transitions' in c) && !('transitionsRateKind' in c)));
  const raw = fixture();
  const none = raw.tiers.all.details.findIndex((d) => !d.positions?.data?.content_pos_data?.length);
  const { files: f2 } = buildCn(raw, dd);
  assert.ok(f2.all.comps.some((c) => !('transitions' in c)));
  assert.ok(none >= 0);
});

test('transitions: an unknown unit id in a board is dropped from it and counted', () => {
  const raw = fixture();
  const i = withPositions(raw);
  const g = raw.tiers.all.details[i].positions.data.excessive_content_data_top5.find((x) => +x.degree === 9) || raw.tiers.all.details[i].positions.data.excessive_content_data_top5.at(-1);
  g.items[0].lineup[0] = '999996';
  const { files, report } = buildCn(raw, dd);
  assert.ok(report.tiers.all.unknownRows.includes('unit 999996'));
  assert.ok(allComps(files).every((c) => (c.transitions || []).every((t) => t.boards.every((b) => b.units.every((u) => dd.champs.includes(u))))));
});

test('key units: units under 5% of the comp boards are left out', () => {
  const raw = fixture();
  const { files } = buildCn(raw, dd);
  const withKey = allComps(files).filter((c) => c.keyUnits.length && 'top1' in c.keyUnits[0]);
  assert.ok(withKey.length);
  for (const c of withKey) for (const k of c.keyUnits) assert.ok(k.share >= KEY_UNIT_MIN_SHARE - 0.0005, k.unit);
  const total = raw.tiers.all.details.reduce((n, d) => n + d.units.data.key_champion_data.length, 0);
  const kept = files.all.comps.reduce((n, c) => n + c.keyUnits.length, 0);
  assert.ok(kept < total, 'some units were under the floor');
});

// Statistics, set data and history (stats.mjs).
// The saved comp lists round use rates to 0.0001, too coarse to estimate a tier's boards: give the variants real ones (300000 boards).
const withBoards = (raw) => {
  for (const t of Object.values(raw.tiers)) for (const g of t.list.main_traits_data) for (const v of g.info.list) v.use_rate = (+v.use_num / 300000).toFixed(5);
  return raw;
};
const statsOf = (raw = fixture(), opts) => buildCn(withBoards(raw), dd, opts);

test('stats: every row has Data Dragon ids, its sample, and never a win rate on augments', () => {
  const { stats, header } = statsOf();
  assert.deepEqual(Object.keys(stats).sort(), ['all', 'master']);
  const s = stats.all;
  assert.equal(s.patch, header.patch);
  assert.equal(s.tier, 'all');
  assert.equal(s.boardsEstimated, true);
  assert.ok(s.rateKinds['units.playRate']);
  const ids = { champs: new Set(dd.champs), traits: new Set(dd.traits), items: new Set(dd.items), augments: new Set(dd.augments) };
  assert.ok(s.units.length > 20 && s.items.length > 20 && s.traits.length && s.augments.length);
  for (const u of s.units) {
    assert.ok(ids.champs.has(u.unit), u.unit);
    assert.ok(u.cost >= 1 && u.cost <= 7);
    assert.ok(u.avgPlace >= 1 && u.avgPlace <= 8 && u.top4 >= u.top1);
    assert.equal(u.ranked, u.boards >= FLOORS.build);
    for (const t of u.traits) assert.ok(ids.traits.has(t), t);
    assert.ok(u.items.length <= 10 && u.builds.length <= 5);
    for (const i of u.items) assert.ok(i.n >= FLOORS.option && ids.items.has(i.item));
    for (const b of u.builds) assert.equal(b.items.length, 3);
  }
  for (const i of s.items) {
    assert.ok(ids.items.has(i.item), i.item);
    assert.ok(['item', 'emblem', 'radiant', 'artifact', 'component', 'support', 'unique', 'other'].includes(i.kind));
    assert.ok(i.holders.length <= 5);
  }
  for (const a of s.augments) {
    assert.ok(ids.augments.has(a.augment), a.augment);
    assert.ok(!('top1' in a) && !('top4' in a) && a.byPick.every((p) => !('top1' in p) && !('top4' in p) && !('share' in p)));
    assert.ok(a.avgPlace > 0 && a.n >= FLOORS.option);
    for (const p of a.byPick) assert.ok(p.avgPlace > 0);
  }
  for (const t of s.traits) for (const l of t.levels) assert.ok(ids.traits.has(t.trait) && l.count >= 1 && l.boards > 0 && l.avgPlace >= 1);
  assert.doesNotMatch(JSON.stringify(s), /\u2014/);
});

test('stats: units and items come from the live patch row, with the change against the patch before', () => {
  const raw = fixture();
  const { stats } = statsOf(raw);
  const a = raw.tiers.all.rankings.units[4].details[0];
  const live = a.list.find((l) => l.cycle === '16.24');
  const prev = a.list.find((l) => l.cycle !== '16.24');
  const u = stats.all.units.find((x) => x.unit === a.hero_id);
  assert.equal(u.avgPlace, Math.round(+live.avg_rank * 100) / 100);
  assert.equal(u.change, prev ? Math.round((+live.avg_rank - +prev.avg_rank) * 100) / 100 : null);
  assert.equal(u.boards, Math.round(+live.use_rate * stats.all.boards * stats.all.estimates.unitsPerBoard));
  const it = raw.tiers.all.rankings.items.details[0];
  const row = stats.all.items.find((x) => x.item === it.equip_id);
  assert.equal(row.boards, Math.round(+it.list.find((l) => l.data.cycle === '16.24').data.use_rate * stats.all.boards * ITEMS_PER_BOARD));
  assert.ok(row.topHolders.length <= 3);
});

test('stats: unknown ids are dropped and counted, never published', () => {
  const raw = fixture();
  raw.tiers.all.rankings.units[4].details[0].hero_id = 'DA_NotInDataDragon';
  raw.tiers.all.rankings.items.details[0].equip_id = 'DA_NoSuchItem';
  const { stats, report } = statsOf(raw);
  assert.ok(report.stats.all.unknown.includes('unit DA_NotInDataDragon') && report.stats.all.unknown.includes('item DA_NoSuchItem'));
  assert.equal(stats.all.hidden.unknownIds, 2);
  assert.ok(stats.all.units.every((u) => u.unit !== 'DA_NotInDataDragon') && stats.all.items.every((i) => i.item !== 'DA_NoSuchItem'));
});

test('stats: rows under the floor are kept and marked, their sub-rows dropped', () => {
  const { stats } = statsOf(fixture(), { floors: { comp: 150, build: 1_000_000_000, option: 1_000_000_000 } });
  assert.ok(stats.all.units.length > 20);
  assert.ok(stats.all.units.every((u) => u.ranked === false && u.items.length === 0 && u.builds.length === 0));
  assert.ok(stats.all.items.every((i) => i.ranked === false && i.holders.length === 0));
  assert.ok(stats.all.traits.every((t) => t.levels.every((l) => l.ranked === false)));
  assert.equal(stats.all.augments.length, 0);
});

test('stats: empty rankings (a tier Tencent has none for) still publish the comp roll-ups and say so', () => {
  const raw = fixture();
  const rk = raw.tiers.master.rankings;
  for (const c of Object.keys(rk.units)) rk.units[c] = { dtstatdate: '', period: '', details: [] };
  rk.unitDays = {};
  rk.items = { details: [] };
  const { stats, days } = statsOf(raw);
  assert.equal(stats.master.units.length, 0);
  assert.equal(stats.master.items.length, 0);
  assert.ok(stats.master.missing.includes('rankings'));
  assert.ok(stats.master.traits.length > 0);
  assert.deepEqual(days.master, []);
});

test('stats: a failed required ranking fails the run; a failed optional cost is listed as missing', async () => {
  const raw = fixture();
  const bad = await collectCn(client(raw, { failRanking: (k, cost, window) => k === 'units' && cost === 3 && !window }));
  assert.match(bad.tiers.all.rankings.units[3].error, /500/);
  assert.throws(() => buildCn(bad, dd), (e) => e instanceof BuildError && /rankings failed/.test(e.message));
  const items = await collectCn(client(raw, { failRanking: (k) => k === 'items' }));
  assert.throws(() => buildCn(items, dd), BuildError);
  const opt = await collectCn(client(raw, { failRanking: (k, cost, window) => k === 'units' && cost === 7 && !window }));
  const { stats } = buildCn(opt, dd);
  assert.deepEqual(stats.all.missing, ['units:7']);
  assert.ok(stats.all.units.every((u) => u.cost !== 7));
});

test('stats: no unit rankings for all ranks stops the run', () => {
  const raw = fixture();
  for (const c of Object.keys(raw.tiers.all.rankings.units)) raw.tiers.all.rankings.units[c] = { details: [] };
  assert.throws(() => buildCn(raw, dd), (e) => e instanceof BuildError && /no unit rankings/.test(e.message));
});

test('stats: a raw file from before rankings existed builds without stats or history', () => {
  const raw = fixture();
  for (const t of Object.values(raw.tiers)) delete t.rankings;
  const r = buildCn(raw, dd);
  assert.deepEqual(r.stats, {});
  assert.deepEqual(r.days, {});
  assert.ok(r.set.units.length > 0);
});

test('set: units, traits, items with recipes and augments with their tier, only the live set', () => {
  const { set, header } = statsOf();
  assert.equal(set.patch, header.patch);
  const ids = { champs: new Set(dd.champs), traits: new Set(dd.traits), items: new Set(dd.items), augments: new Set(dd.augments) };
  for (const u of set.units) assert.ok(ids.champs.has(u.unit) && u.cost >= 1 && u.traits.every((t) => ids.traits.has(t)));
  for (const t of set.traits) assert.ok(ids.traits.has(t.trait) && t.breakpoints.every((b) => b.count >= 1 && ['bronze', 'silver', 'gold', 'prismatic', 'unique', null].includes(b.style)));
  assert.ok(set.items.some((i) => i.recipe?.length === 2 && i.recipe.every((c) => /^DA_Component_/.test(c))));
  assert.ok(set.items.every((i) => ids.items.has(i.item)));
  assert.ok(set.augments.length && set.augments.every((a) => ids.augments.has(a.augment) && ['silver', 'gold', 'prismatic'].includes(a.tier)));
  assert.ok(JSON.stringify(set).length < 80_000);
});

// History.
test('history: the unit days split at the patch start, the newest day has the comps and the unit boards', () => {
  const raw = fixture();
  assert.equal(fitPatchDays(raw.tiers.all.rankings, '16.24'), 3);
  const { days, report } = statsOf(raw);
  const d = days.all;
  assert.equal(d.length, 10);
  assert.deepEqual(d.map((x) => x.date), [...d.map((x) => x.date)].sort());
  assert.deepEqual([...new Set(d.slice(0, 7).map((x) => x.patch))], ['16.23']);
  assert.deepEqual([...new Set(d.slice(7).map((x) => x.patch))], ['16.24']);
  assert.equal(report.history.patchDays, 3);
  const last = d.at(-1);
  assert.ok(Object.keys(last.comps).length >= 1);
  for (const [id, v] of Object.entries(last.comps)) assert.ok(id.includes('~') && v[0] >= 1 && v[0] <= 8 && v[2] >= FLOORS.option);
  assert.ok(Object.values(last.units).every((v) => v.length === 3 && (v[2] === null || v[2] >= 0)));
  assert.ok(Object.values(d[0].units).every((v) => v[2] === null), 'older days have no board count');
  assert.deepEqual(d[0].comps, {});
});

test('history: a comp list of another day is left out, a failed one too, the units stay', () => {
  const raw = fixture();
  raw.tiers.all.rankings.compsDay.dtstatdate = '20261201';
  const a = statsOf(raw);
  assert.deepEqual(a.days.all.at(-1).comps, {});
  assert.match(a.report.history.all.compsSkipped, /20261201/);
  assert.ok(Object.keys(a.days.all.at(-1).units).length > 0);
  const raw2 = fixture();
  raw2.tiers.all.rankings.compsDay = { error: 'HTTP 502' };
  assert.equal(statsOf(raw2).report.history.all.compsSkipped, 'HTTP 502');
});

test('history: append, replace the same date, keep comps of days the run has none for, trim to 90', () => {
  const day = (date, avg, comps = {}) => ({ date, patch: '16.24', comps, units: { DA_Jhin19: [avg, 0.01, null] } });
  const prev = [day('2026-12-10', 3, { c1: [3, 0.1, 100] }), day('2026-12-11', 3.1)];
  const out = mergeHistory(prev, [day('2026-12-10', 3.5), day('2026-12-12', 3.3, { c1: [3.3, 0.1, 90] })]);
  assert.deepEqual(out.map((x) => x.date), ['2026-12-10', '2026-12-11', '2026-12-12']);
  assert.equal(out[0].units.DA_Jhin19[0], 3.5, 'units replaced');
  assert.deepEqual(out[0].comps, { c1: [3, 0.1, 100] }, 'comps kept');
  assert.deepEqual(out[2].comps, { c1: [3.3, 0.1, 90] });
  const many = Array.from({ length: 100 }, (_, i) => day(`2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, 3));
  const cut = mergeHistory(many.slice(0, 60), many.slice(60));
  assert.equal(cut.length, HISTORY_DAYS);
  assert.equal(cut.at(-1).date, many.at(-1).date);
  assert.equal(nextDay('20261231'), '20270101');
});

test('branch: stats, set and history are written, listed in the index and carried over; an identical rerun changes nothing', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tft-'));
  const { header, files, stats, set, days } = statsOf();
  const out1 = path.join(tmp, 'out1');
  const first = writeBranch(out1, null, header, files, Date.parse(header.fetchedAt), { stats, set, days });
  assert.equal(first.changed, true);
  assert.ok(fs.existsSync(path.join(out1, '16.24', 'cn', 'all.stats.json')));
  assert.ok(fs.existsSync(path.join(out1, '16.24', 'set.json')));
  assert.ok(fs.existsSync(path.join(out1, 'history', 'cn', 'all.json')));
  const idx = JSON.parse(fs.readFileSync(path.join(out1, 'index.json'), 'utf8'));
  const p = idx.patches[0];
  assert.deepEqual(Object.keys(p.sources.cn.tiers).sort(), ['all', 'master'], 'stats files are not tiers');
  assert.equal(p.set, 19);
  assert.deepEqual(p.setData, { file: '16.24/set.json' });
  assert.equal(p.sources.cn.tiers.all.stats.file, '16.24/cn/all.stats.json');
  assert.equal(p.sources.cn.tiers.all.stats.units, stats.all.units.length);
  assert.equal(idx.history.cn.all.file, 'history/cn/all.json');
  assert.equal(idx.history.cn.all.days, 10);
  assert.equal(idx.schema, 1);

  // Same data an hour later: nothing to commit.
  const later = new Date(Date.parse(header.fetchedAt) + 3600e3).toISOString();
  const re = statsOf();
  const stamp = (f) => ({ ...f, fetchedAt: later });
  const again = writeBranch(path.join(tmp, 'out2'), out1, stamp(re.header), Object.fromEntries(Object.entries(re.files).map(([k, f]) => [k, stamp(f)])), Date.parse(later), {
    stats: Object.fromEntries(Object.entries(re.stats).map(([k, f]) => [k, stamp(f)])),
    set: stamp(re.set),
    days: re.days,
  });
  assert.equal(again.changed, false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'out2', 'history', 'cn', 'all.json'), 'utf8')).days, JSON.parse(fs.readFileSync(path.join(out1, 'history', 'cn', 'all.json'), 'utf8')).days);

  // A new day: appended after the old ones, and a tier the run has no days for keeps its history.
  const next = structuredClone(re.days);
  next.all = [{ ...next.all.at(-1), date: '2026-12-13' }];
  delete next.master;
  const out3 = path.join(tmp, 'out3');
  const third = writeBranch(out3, path.join(tmp, 'out2'), re.header, re.files, Date.parse(header.fetchedAt), { stats: re.stats, set: re.set, days: next });
  assert.equal(third.changed, true);
  const h = JSON.parse(fs.readFileSync(path.join(out3, 'history', 'cn', 'all.json'), 'utf8'));
  assert.equal(h.to, '2026-12-13');
  assert.equal(h.days.length, 11);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out3, 'history', 'cn', 'master.json'), 'utf8')).days.length, 8);

  // Old patches still carry over whole, with their stats.
  const out4 = path.join(tmp, 'out4');
  const newer = { ...re.header, patch: '16.25' };
  writeBranch(out4, out3, newer, Object.fromEntries(Object.entries(re.files).map(([k, f]) => [k, { ...f, patch: '16.25' }])), Date.parse(header.fetchedAt), { days: {} });
  assert.ok(fs.existsSync(path.join(out4, '16.24', 'cn', 'all.stats.json')));
  assert.ok(fs.existsSync(path.join(out4, 'history', 'cn', 'all.json')));
  fs.rmSync(tmp, { recursive: true, force: true });
});
