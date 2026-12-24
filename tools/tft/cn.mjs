// Tencent's Teamfight Tactics statistics for the Chinese servers (the numbers behind lol.qq.com/tft
// and 掌上英雄联盟's comp pages), and Tencent's static TFT data that maps their ids to Data Dragon's.
//
// Statistics: one POST endpoint, no login. The body names a data set (`req_alias`) and its
// parameters (`req_params`); every value is a string. Found 2026-12-12 in
// https://game.gtimg.cn/images/lol/zmtftzone/winlineuplibpbe/tftdatalib.es5.umd.js.
//
// Ids: statistics use Tencent's numeric unit ids (`100601`) and trait ids (`10518`); items and
// augments already use Data Dragon's ids (`DA_SpearOfShojin`). Tencent's static data maps the
// numeric ids: a unit's `hero_EN_name` and a trait's `characterid` are Data Dragon ids.

export const PROXY = 'https://mlol.qt.qq.com/go/exploit/proxy';
export const STATIC = 'https://game.gtimg.cn/images/lol/act/img/tft/js';
export const GUIDES = 'https://game.gtimg.cn/images/lol/act/tftzlkauto/json/lineupJson';

/** Rank filter (`tier_part`), as Tencent's pages name them. */
export const TIERS = {
  all: '255',
  master: '0', // 大师以上
  diamond: '1', // 钻石以上
  gold_emerald: '2', // 黄金+铂金+翡翠
  below_gold: '3', // 黄金以下
};

/** Time window (`time_type`): the current patch, or the latest day. */
export const WINDOWS = { patch: 'v', day: 'd' };

/** Ranked TFT. Double Up (1160) answers with no data. */
export const RANKED = '1100';

export class TencentError extends Error {}

async function getJson(url, init, { tries = 4, timeoutMs = 30_000 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (r.status === 429 || r.status >= 500) throw new TencentError(`${url}: HTTP ${r.status}`);
      if (!r.ok) throw new TencentError(`${url}: HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      last = e;
      if (i + 1 < tries) await new Promise((res) => setTimeout(res, 1000 * 2 ** i));
    }
  }
  throw last;
}

/** One statistics request. Throws unless Tencent answers `result: 0` with data. */
export async function stat(alias, params) {
  const body = { req_alias: alias, is_return_source: 0, version_id: 'v1', req_params: params };
  const r = await getJson(PROXY, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (+r.result !== 0 || !r.data) throw new TencentError(`${alias}: result ${r.result} ${r.err_msg || r.msg || ''}`.trim());
  return r.data;
}

/** Trait list as the comp requests want it: `traitId,count;traitId,count`. */
export const traitParam = (list) => list.map((t) => `${t.trait_id},${t.chess_num}`).join(';');

/** Comps of the window: groups by main traits, each with its board variants. */
export const comps = ({ tier = TIERS.all, window = WINDOWS.patch } = {}) =>
  stat('tft_lineup_group_list', { queue_id: RANKED, tier_part: tier, time_type: window });

/**
 * One board variant's detail. Tencent needs the full unit list and the minor traits as well as
 * the main traits and carry; with any of them left out it answers with empty data.
 */
export function variantParams(group, variant, { tier = TIERS.all, window = WINDOWS.patch } = {}) {
  return {
    champion_content_id: variant.lineup.join(','),
    main_traits_id: traitParam(group.main_trait_list),
    mc_champion_id: group.info.main_c_chess_id,
    minor_traits_id: traitParam(variant.sub_trait_list),
    queue_id: RANKED,
    tier_part: tier,
    time_type: window,
  };
}

/** Augments, items by unit, key units, final levels, more variants. */
export const compDetail = (params) => stat('tft_lineup_all_detail', params);

/**
 * Where the comp's units stand: for each unit, the hexes players put it on (`position`, with use
 * and win rates), plus whole-board placements. Same params as the detail. Empty arrays for some comps.
 */
export const compPositions = (params) => stat('tft_lineup_position', params);

/**
 * Per-unit numbers of the comp (star shares, items held, avg rank and its change since the last
 * period, top 1 / top 4, use rate): up to 20 units in `key_champion_data`. Takes the comp's main
 * traits and carry only: no board or minor traits.
 */
export const compUnits = ({ main_traits_id, mc_champion_id, queue_id, tier_part, time_type }) =>
  stat('tft_lineup_key_chess', { main_traits_id, mc_champion_id, queue_id, tier_part, time_type });

/** The comp's final boards by the level the player ended on (not round-by-round play). */
export const compByLevel = (params) => stat('tft_lineup_change_list', params);

/** Every unit (of one cost) by patch: avg rank, top 1, top 4, use rate. */
export const units = ({ tier = TIERS.all, window = WINDOWS.patch, cost } = {}) =>
  stat('tft_hero_ranking', { tier_part: tier, base_price: String(cost), iqueue_id: RANKED, time_type: window });

/** Every item by patch, with the units it does best on. */
export const items = ({ tier = TIERS.all, window = WINDOWS.patch } = {}) =>
  stat('tft_equip_ranking', { tier_part: tier, itemtype: '-1', iqueue_id: RANKED, time_type: window });

/** Trait strength per breakpoint. */
export const traits = ({ tier = TIERS.all } = {}) =>
  stat('tft_trait_strength_trend', { tier_part: tier, battletype: RANKED });

/** Tencent's static data for the live set: units, origins, classes, items, augments. */
export async function staticData() {
  const get = (name) => getJson(`${STATIC}/${name}.js`);
  const [chess, race, job, equip, hex] = await Promise.all(['chess', 'race', 'job', 'equip', 'hex'].map(get));
  return { version: chess.version, season: chess.season, time: chess.time, chess, race, job, equip, hex };
}

/**
 * Static data with each unit name that is only spelled differently from Data Dragon's put right
 * (`DA_Ahri19` is `DA_19_Ahri`), and the list of those repairs. A name is repaired only when exactly
 * one champion fits and no other Tencent unit is or would become it; any other unknown name stays.
 */
export function repairUnits(st, dd) {
  const set = String(st.season).split('.S')[1];
  const key = (name) => name.replace(/^DA/, '').replaceAll('_', '').replace(new RegExp(`(?<!\\d)${set}(?!\\d)`), '').toLowerCase();
  const names = new Set(st.chess.data.map((c) => c.hero_EN_name));
  const found = [];
  for (const { chessId: id, hero_EN_name: from } of st.chess.data) {
    if (!from || dd.champs.includes(from)) continue;
    const fits = dd.champs.filter((c) => key(c) === key(from));
    if (fits.length === 1 && !names.has(fits[0])) found.push({ id, from, to: fits[0] });
  }
  const repairs = found.filter((r) => found.every((o) => o === r || o.to !== r.to));
  const to = new Map(repairs.map((r) => [r.id, r.to]));
  const data = st.chess.data.map((c) => (to.has(c.chessId) ? { ...c, hero_EN_name: to.get(c.chessId) } : c));
  return { st: { ...st, chess: { ...st.chess, data } }, repairs };
}

/** Numeric id to Data Dragon id, for units and traits. Give it repaired static data (`repairUnits`). */
export function idMaps(st) {
  const units = new Map(st.chess.data.filter((c) => c.hero_EN_name).map((c) => [c.chessId, c.hero_EN_name]));
  const traits = new Map([...st.race.data, ...st.job.data].map((t) => [t.traitId, t.characterid]));
  return { units, traits };
}

/** Item recipes: completed item to its two components, all Data Dragon ids. */
export function recipes(st) {
  const byId = new Map(st.equip.data.map((e) => [e.equipId, e.englishName]));
  const out = new Map();
  for (const e of st.equip.data) {
    if (!e.formula) continue;
    const parts = e.formula.split(',').map((id) => byId.get(id) || id);
    out.set(e.englishName, parts);
  }
  return out;
}

/** Tencent's editorial comp guides for a set (`s19`): written, not measured. */
export async function guides(set) {
  const r = await fetch(`${GUIDES}/${set}/6/lineup_detail_total.json`, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new TencentError(`guides ${set}: HTTP ${r.status}`);
  // The guides' text holds raw line breaks inside JSON strings.
  const raw = JSON.parse((await r.text()).replace(/[\u0000-\u001f]/g, ' '));
  return raw.lineup_list.map((g) => ({ ...g, detail: JSON.parse(g.detail.replace(/[\u0000-\u001f]/g, ' ')) }));
}
