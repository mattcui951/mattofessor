// The build from saved Tencent data (fixtures/cn): what gets published, and what stops a run.
// Covers old patches, missing ids, small samples and API failures.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCn, collectCn, writeBranch, BuildError, FLOORS, components, ci95 } from './build.mjs';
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

function client(raw, { failDetail = () => false, failComps = false } = {}) {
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
