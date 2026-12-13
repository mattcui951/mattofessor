// Makes the test fixtures from a real run: `node build.mjs --out <dir> --raw <dir>` saves what
// Tencent sent; this keeps a few comps of two rank tiers and only the static rows they use.
//
//   node fixtures/trim-raw.mjs <raw.json.gz>
//
// Writes fixtures/cn/raw.json (Tencent, trimmed) and fixtures/cn/dd.json (Data Dragon's ids).
// The unit, item and day rankings (stats.mjs) are cut to the most played rows of each cost.
// Tencent's statistics hold no player data.

import fs from 'node:fs';
import zlib from 'node:zlib';
import { dataDragon } from '../dd.mjs';

const src = process.argv[2];
if (!src) throw new Error('usage: node fixtures/trim-raw.mjs <raw.json.gz>');
const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(src)));
const COMPS = 4;
const VARIANTS = 4;

const tiers = {};
for (const name of ['all', 'master']) {
  const { list, details } = raw.tiers[name];
  // The most played comps, so their builds clear the floors. Some of them have no positions
  // (Tencent sends empty arrays): keep the most played one of those too, for the tests.
  const ranked = list.main_traits_data
    .map((g, i) => ({ i, n: (details[i]?.detail?.level_data || []).reduce((s, l) => s + +l.info.use_num, 0), pos: !!details[i]?.positions?.data?.content_pos_data?.length }))
    .sort((a, b) => b.n - a.n);
  const top = ranked.slice(0, COMPS);
  const noPos = ranked.find((x) => !x.pos);
  if (noPos && !top.some((x) => !x.pos)) top[COMPS - 1] = noPos;
  const order = top.map((x) => x.i);
  tiers[name] = {
    list: {
      ...list,
      main_traits_data: order.map((i) => {
        const g = list.main_traits_data[i];
        return { ...g, info: { ...g.info, list: g.info.list.slice(0, VARIANTS) } };
      }),
      transfer_traits_data: [],
    },
    rankings: raw.tiers[name].rankings,
    details: order.map((i) => {
      const d = details[i];
      // Most of a positions answer is the transition boards' own positions and items, which
      // nothing reads: keep the boards (top 5 per level) without them.
      if (d?.positions?.data) {
        const top5 = (d.positions.data.excessive_content_data_top5 || []).map((g) => ({
          ...g,
          items: g.items.map(({ degree, rank, lineup, win_rate, use_rate }) => ({ degree, rank, lineup, win_rate, use_rate })),
        }));
        d.positions.data = { ...d.positions.data, excessive_content_data: [], excessive_content_data_top5: top5 };
      }
      if (!d?.byLevel) return d;
      const byLevel = { ...d.byLevel, lineup_data: [], lineup_add_data: [] };
      return { ...d, byLevel };
    }),
  };
}

// Rankings: the most played units of each cost and items, the live and the previous patch row only.
const PATCH = raw.static.version;
const UNITS_PER_COST = 8;
const ITEMS_KEPT = 40;
for (const name of Object.keys(tiers)) {
  const rk = raw.tiers[name].rankings;
  if (!rk) continue;
  const keepUnits = new Set();
  const units = {};
  for (const [cost, a] of Object.entries(rk.units)) {
    const live = (a.details || []).filter((d) => d.list.some((l) => l.cycle === PATCH)).sort((x, y) => +y.list.find((l) => l.cycle === PATCH).use_rate - +x.list.find((l) => l.cycle === PATCH).use_rate).slice(0, UNITS_PER_COST);
    live.forEach((d) => keepUnits.add(d.hero_id));
    units[cost] = { ...a, details: live.map((d) => ({ ...d, list: d.list.slice(0, 2) })) };
  }
  const unitDays = {};
  for (const [cost, a] of Object.entries(rk.unitDays)) unitDays[cost] = { ...a, details: (a.details || []).filter((d) => keepUnits.has(d.hero_id)) };
  const liveItems = (rk.items.details || []).filter((d) => d.list.some((l) => l.data?.cycle === PATCH)).sort((x, y) => +y.list.find((l) => l.data?.cycle === PATCH).data.use_rate - +x.list.find((l) => l.data?.cycle === PATCH).data.use_rate).slice(0, ITEMS_KEPT);
  const items = { ...rk.items, details: liveItems.map((d) => ({ ...d, list: d.list.slice(0, 2).map((l) => ({ ...l, hero_list: (l.hero_list || []).slice(0, 3).map(({ hero_id2 }) => ({ hero_id2 })) })) })) };
  // The day comp list: the kept comps only (same group ids), four variants each.
  const key = (g) => g.info.main_c_chess_id + "~" + g.main_trait_list.map((t) => t.trait_id + "." + t.chess_num).join("+");
  const ids = new Set(tiers[name].list.main_traits_data.map(key));
  const cd = rk.compsDay;
  const compsDay = cd.error ? cd : { ...cd, main_traits_data: cd.main_traits_data.filter((g) => ids.has(key(g))).map((g) => ({ ...g, info: { ...g.info, list: g.info.list.slice(0, 4) } })), transfer_traits_data: [] };
  tiers[name].rankings = { units, unitDays, items, compsDay };
}

// Static rows the kept comps use (every id string found in them), with the fields the build reads.
const text = JSON.stringify(tiers);
const used = (id) => text.includes(`"${id}"`);
const st = raw.static;
const trimmed = {
  version: st.version,
  season: st.season,
  time: st.time,
  chess: { ...st.chess, data: st.chess.data.filter((c) => used(c.chessId) || used(c.hero_EN_name)).map(({ chessId, hero_EN_name, displayName, price, raceIds, jobIds }) => ({ chessId, hero_EN_name, displayName, price, raceIds, jobIds })) },
  race: { ...st.race, data: st.race.data.filter((t) => used(t.traitId)).map(({ traitId, characterid, name, level, race_color_list }) => ({ traitId, characterid, name, race_color_list, level: Object.fromEntries(Object.keys(level || {}).map((k) => [k, ''])) })) },
  job: { ...st.job, data: st.job.data.filter((t) => used(t.traitId)).map(({ traitId, characterid, name, level, job_color_list }) => ({ traitId, characterid, name, job_color_list, level: Object.fromEntries(Object.keys(level || {}).map((k) => [k, ''])) })) },
  equip: { ...st.equip, data: st.equip.data.filter((e) => e.formula || e.englishName.startsWith('DA_Component_') || used(e.englishName)).map(({ equipId, englishName, formula, type }) => ({ equipId, englishName, formula, type })) },
  hex: { data: Object.fromEntries(Object.entries(st.hex.data).filter(([, h]) => used(h.augments)).map(([k, h]) => [k, { id: h.id, type: h.type, augments: h.augments, isShow: h.isShow }])) },
};

const dir = new URL('./cn/', import.meta.url);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(new URL('raw.json', dir), JSON.stringify({ fetchedAt: raw.fetchedAt, static: trimmed, tiers }) + '\n');
const dd = await dataDragon();
fs.writeFileSync(new URL('dd.json', dir), JSON.stringify(dd) + '\n');
console.log(`fixtures from ${raw.fetchedAt}: ${Object.entries(tiers).map(([n, t]) => `${n} ${t.list.main_traits_data.length} comps`).join(', ')}; Data Dragon ${dd.version}`);
