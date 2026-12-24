// Checks Tencent's CN TFT statistics end to end and reports what the pipeline can rely on:
// every data set answers, every id maps to Data Dragon, the set and patch match.
//
//   node probe-cn.mjs
//
// Test fixtures come from a real build instead: see fixtures/trim-raw.mjs.
//
// Exits 1 when a data set fails or ids do not map, so it can run as a check in CI.

import * as cn from './cn.mjs';

const problems = [];
const say = (...a) => console.log(...a);

async function dd() {
  const versions = await (await fetch('https://ddragon.leagueoflegends.com/api/versions.json')).json();
  const v = versions[0];
  const get = async (f) => (await (await fetch(`https://ddragon.leagueoflegends.com/cdn/${v}/data/en_US/${f}.json`)).json()).data;
  const [champs, traits, items, augments] = await Promise.all(['tft-champion', 'tft-trait', 'tft-item', 'tft-augments'].map(get));
  return { version: v, champs: new Set(Object.keys(champs)), traits: new Set(Object.keys(traits)), items: new Set(Object.keys(items)), augments: new Set(Object.keys(augments)) };
}

const st = await cn.staticData();
const dragon = await dd();
const repaired = cn.repairUnits(st, { champs: [...dragon.champs] });
const maps = cn.idMaps(repaired.st);
for (const r of repaired.repairs) say(`unit ${r.id} is named ${r.from}; using ${r.to}`);
say(`Tencent static data: ${st.season} patch ${st.version} (${st.time}); Data Dragon ${dragon.version}`);
if (!dragon.version.startsWith(st.version + '.')) problems.push(`CN static patch ${st.version} is not Data Dragon's ${dragon.version}`);

// Comps, per rank filter.
let all;
for (const [name, tier] of Object.entries(cn.TIERS)) {
  const d = await cn.comps({ tier });
  const variants = d.main_traits_data.flatMap((g) => g.info.list);
  const games = variants.reduce((n, v) => n + +v.use_num, 0);
  say(`comps ${name.padEnd(12)} patch ${d.period} day ${d.dtstatdate}: ${d.main_traits_data.length} comps, ${variants.length} variants, ${games} games over listed variants`);
  if (tier === cn.TIERS.all) all = d;
}
if (!all.main_traits_data.length) problems.push('no comps for all ranks');

// Every id the comps use maps to Data Dragon.
const unitIds = new Set(all.main_traits_data.flatMap((g) => [g.info.main_c_chess_id, ...g.info.list.flatMap((v) => v.lineup)]));
const traitIds = new Set(all.main_traits_data.flatMap((g) => [...g.main_trait_list, ...g.info.list.flatMap((v) => v.sub_trait_list)].map((t) => t.trait_id)));
const itemIds = new Set(all.main_traits_data.flatMap((g) => g.info.list.flatMap((v) => [...v.main_c_chess_equip, ...v.assist_chess_equip])));
const badUnits = [...unitIds].filter((i) => !dragon.champs.has(maps.units.get(i)));
const badTraits = [...traitIds].filter((i) => !dragon.traits.has(maps.traits.get(i)));
const badItems = [...itemIds].filter((i) => !dragon.items.has(i));
say(`ids: ${unitIds.size} units (${badUnits.length} unmapped), ${traitIds.size} traits (${badTraits.length}), ${itemIds.size} items (${badItems.length})`);
for (const [what, bad] of [['units', badUnits], ['traits', badTraits], ['items', badItems]]) if (bad.length) problems.push(`${what} not in Data Dragon: ${bad.join(' ')}`);

// The most played comp's detail and by-level boards.
const byGames = (g) => g.info.list.reduce((n, v) => n + +v.use_num, 0);
const top = [...all.main_traits_data].sort((a, b) => byGames(b) - byGames(a))[0];
const params = cn.variantParams(top, top.info.list[0]);
const detail = await cn.compDetail(params);
const levels = await cn.compByLevel(params);
const units = await cn.compUnits(params);
const pos = await cn.compPositions(params);
say(`detail of ${params.main_traits_id} (carry ${maps.units.get(top.info.main_c_chess_id)}): ${detail.lineup_data.use_num} games, ${detail.augment_data.length} augments, ${detail.key_champion_units_data.length} units with items, levels ${detail.level_data.map((l) => l.degree).join('/')}, stages ${JSON.stringify(detail.lineup_data.stages)}`);
say(`by level: ${levels.level_change_lineup_data.map((l) => `L${l.level} avg ${l.avg_rank}`).join(', ')}`);
if (!+detail.lineup_data.use_num) problems.push('comp detail came back empty');
say(`comp units: ${units.key_champion_data.length} units (first: ${JSON.stringify(units.key_champion_data[0]?.info)})`);
if (!units.key_champion_data.length) problems.push('comp units (tft_lineup_key_chess) came back empty');
say(`positions of that comp: ${pos.content_pos_data.length} units, ${pos.final_pos_data.length} in the final board, ${pos.excessive_content_data.length} transition boards`);

// Positions are empty for some comps; the all tier must have them for most, or the data set broke.
let withPositions = 0;
let positionCalls = 0;
for (const g of all.main_traits_data) {
  const p = await cn.compPositions(cn.variantParams(g, g.info.list[0]));
  positionCalls++;
  if (p.content_pos_data?.length) withPositions++;
}
say(`comps with positions: ${withPositions} of ${positionCalls}`);
if (!withPositions) problems.push('no comp of the all tier has positions (tft_lineup_position)');
const badAug = detail.augment_data.map((a) => a.rune_id).filter((a) => !dragon.augments.has(a));
if (badAug.length) problems.push(`augments not in Data Dragon: ${badAug.join(' ')}`);

// Units and items rankings.
// They list every unit and item of recent sets with one row per patch (`cycle`), rates only: no
// game counts. Only the rows of the live patch count.
const patch = all.period;
const u4 = await cn.units({ cost: 4 });
const it = await cn.items();
const liveUnits = u4.details.filter((d) => d.list.some((l) => l.cycle === patch));
const liveItems = it.details.filter((d) => d.list.some((l) => l.data?.cycle === patch));
const badRankUnits = liveUnits.map((d) => d.hero_id).filter((id) => !dragon.champs.has(id));
say(`units cost 4: ${liveUnits.length} with ${patch} rows of ${u4.details.length} (${badRankUnits.length} ids not in Data Dragon); items: ${liveItems.length} with ${patch} rows of ${it.details.length}`);
if (!liveUnits.length || !liveItems.length) problems.push(`unit or item rankings have no ${patch} rows`);
if (badRankUnits.length) problems.push(`ranking unit ids not in Data Dragon: ${badRankUnits.join(' ')}`);
const recipes = cn.recipes(st);
say(`recipes: ${recipes.size} completed items`);

// Editorial guides (written by Tencent's editors).
const set = 's' + st.season.split('.S')[1];
const g = await cn.guides(set);
const withRounds = g.filter((x) => x.detail.early_round || x.detail.metaphase_round).length;
say(`guides ${set}: ${g.length}, ${withRounds} with early/mid rounds (e.g. ${g[0]?.detail.early_round} / ${g[0]?.detail.metaphase_round}), latest edit ${g.map((x) => x.update_time).sort().at(-1)}`);

if (problems.length) {
  console.error('\nPROBLEMS:\n- ' + problems.join('\n- '));
  process.exit(1);
}
say('\nOK');
