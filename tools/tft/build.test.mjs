// The build from saved Tencent data (fixtures/cn): what gets published, and what stops a run.
// Covers old patches, missing ids, small samples and API failures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCn, collectCn, writeBranch, BuildError, FLOORS, KEY_UNIT_MIN_SHARE, components, ci95 } from './build.mjs';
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

test('missing ids: a comp whose carry is unknown is dropped and counted; too many stop the run', () => {
  const raw = fixture();
  raw.tiers.all.list.main_traits_data[1].info.main_c_chess_id = '999999';
  assert.throws(() => buildCn(raw, dd), (e) => e instanceof BuildError && /unit 999999/.test(e.message));
  const { files, report } = buildCn(raw, dd, { maxDropped: 0.5 });
  assert.equal(files.all.hidden.unknownIds, 1);
  assert.deepEqual(report.tiers.all.unknown, ['unit 999999']);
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

function client(raw, { failDetail = () => false, failComps = false, failPositions = false, failUnits = false } = {}) {
  const tierOf = (part) => ({ 255: 'all', 0: 'master' })[part];
  const byKey = new Map();
  for (const [name, t] of Object.entries(raw.tiers)) t.details.forEach((d) => byKey.set(`${name}|${JSON.stringify(d.params)}`, d));
  return {
    staticData: async () => raw.static,
    comps: async ({ tier }) => {
      if (failComps) throw new Error('HTTP 502');
      return raw.tiers[tierOf(tier)]?.list || { period: raw.static.version, main_traits_data: [] };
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
