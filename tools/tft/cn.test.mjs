// Offline checks of the Tencent client helpers against the saved fixtures (fixtures/cn, made by
// fixtures/trim-raw.mjs from a real run). The live check is probe-cn.mjs.

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as cn from './cn.mjs';

const raw = JSON.parse(fs.readFileSync(new URL('./fixtures/cn/raw.json', import.meta.url), 'utf8'));

test('trait lists become traitId,count;traitId,count', () => {
  assert.equal(cn.traitParam([{ trait_id: '10518', chess_num: '6' }, { trait_id: '10536', chess_num: '5' }]), '10518,6;10536,5');
  assert.equal(cn.traitParam([]), '');
});

test('variant params carry the full unit list and the minor traits', () => {
  const g = raw.tiers.all.list.main_traits_data[0];
  const v = g.info.list[0];
  const p = cn.variantParams(g, v, { tier: cn.TIERS.master });
  assert.equal(p.champion_content_id, v.lineup.join(','));
  assert.equal(p.mc_champion_id, g.info.main_c_chess_id);
  assert.equal(p.main_traits_id, cn.traitParam(g.main_trait_list));
  assert.equal(p.minor_traits_id, cn.traitParam(v.sub_trait_list));
  assert.equal(p.queue_id, '1100');
  assert.equal(p.tier_part, '0');
});

test('saved details are per comp: id is queue#traits$carry', () => {
  raw.tiers.all.list.main_traits_data.forEach((g, i) => {
    const d = raw.tiers.all.details[i].detail;
    const id = Buffer.from(d.id.split('_')[1], 'base64').toString();
    assert.equal(id, `1100#${g.main_trait_list.map((t) => t.trait_id).join(';')}$${g.info.main_c_chess_id}`);
  });
});

test('a unit name only spelled differently gets its Data Dragon id, an ambiguous or taken one does not', () => {
  const repair = (names, champs) => {
    const st = { season: '2026.S19', chess: { data: names.map((hero_EN_name, i) => ({ chessId: String(i), hero_EN_name })) } };
    const r = cn.repairUnits(st, { champs });
    return { names: r.st.chess.data.map((c) => c.hero_EN_name), repairs: r.repairs };
  };
  assert.deepEqual(repair(['DA_Ahri19', 'DA_Jhin19'], ['DA_19_Ahri', 'DA_Jhin19']), { names: ['DA_19_Ahri', 'DA_Jhin19'], repairs: [{ id: '0', from: 'DA_Ahri19', to: 'DA_19_Ahri' }] });
  assert.deepEqual(repair(['DA_Ahri19'], ['DA_19_Ahri', 'DA_19Ahri']).repairs, [], 'two champions have the key');
  assert.deepEqual(repair(['DA_Ahri19', 'DA_19_Ahri'], ['DA_19_Ahri']).repairs, [], 'another unit is that champion');
  assert.deepEqual(repair(['DA_Ahri19'], ['DA_18_Ahri']).repairs, [], 'another set');
  assert.deepEqual(repair(['DA_SeraphineIndie19'], ['DA_19_Seraphine', 'DA_Seraphine19_Indie']).names, ['DA_Seraphine19_Indie'], 'set number in the middle');
  assert.deepEqual(repair(['DA_Ahri191'], ['DA_Ahri1']).repairs, [], 'part of a longer number is not the set number');
  assert.deepEqual(repair(['DA_Ahri19', 'DA_19Ahri'], ['DA_19_Ahri']).repairs, [], 'two units would be the same champion');
  assert.deepEqual(repair(['DA_Rakan19_Clone', undefined], ['DA_Rakan19']).repairs, []);
});

test('recipes resolve to two components', () => {
  const r = cn.recipes(raw.static);
  assert.ok(r.size > 40);
  for (const [item, parts] of r) {
    assert.equal(parts.length, 2, item);
    for (const p of parts) assert.match(p, /^DA_Component_/, `${item}: ${p}`);
  }
});

test('a server error is retried, then the answer is used', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const fetch = mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) return new Response('busy', { status: 502 });
    return Response.json({ result: 0, data: { ok: 1 } });
  });
  const p = cn.stat('tft_lineup_group_list', {});
  await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(1000);
  assert.deepEqual(await p, { ok: 1 });
  assert.equal(calls, 2);
  fetch.mock.restore();
});

test('an error answer from Tencent throws instead of returning empty data', async () => {
  const fetch = mock.method(globalThis, 'fetch', async () => Response.json({ result: -5, msg: 'version not found' }));
  await assert.rejects(cn.stat('tft_lineup_group_list', {}), (e) => e instanceof cn.TencentError && /version not found/.test(e.message));
  fetch.mock.restore();
});
