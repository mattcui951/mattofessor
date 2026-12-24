// The reference files (ref.mjs): markup, templates, stats and the translation memory. Fixtures are
// cut from the real Tencent files (Graves, the Arcanist trait, Guinsoo's Rageblade).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  LANGS,
  TRANSLATED,
  cleanMarkup,
  firstVersion,
  traitText,
  breakpointText,
  nameIndex,
  extract,
  fill,
  sha1,
  checkTranslation,
  loadMemory,
  parseItemStats,
  cdragonNames,
  sharedTexts,
  ddItemId,
  zhModel,
  buildFiles,
  buildRefs,
  templatesOf,
  missingFor,
  I18N_DIR,
} from './ref.mjs';
import { writeBranch } from './build.mjs';

const GRAVES = {
  chessId: '100597',
  displayName: '格雷福斯',
  raceIds: 'DA_OceanSong19',
  jobIds: 'DA_Renegade19',
  price: '4',
  skillName: '左手腾空',
  skillIntroduce: '接下来的2次攻击获得125%攻击速度，冲刺至目标，并且将普通攻击替换为以锥形范围发射5发子弹，每发造成47/70/360物理伤害。击杀时，强化额外的一次攻击。',
  skillDetail: '接下来的2次攻击获得125%攻击速度，冲刺至目标，并且将普通攻击替换为以锥形范围发射5发子弹，每发造成47/70/360物理伤害。击杀时，强化额外的一次攻击。',
  life: '1100',
  magic: '30',
  startMagic: '0',
  armor: '60',
  spellBlock: '60',
  attackMag: '1.5',
  attack: '85',
  attackSpeed: '0.6',
  attackRange: '2',
  crit: '25',
  originalImage: 'https://example.invalid/t_graves19_spellicon.png',
  lifeMag: '1.8',
  hero_EN_name: 'DA_Graves19',
  chessRole: '物理战士',
  crit_damage: '140',
  attackData: '85/128/191',
  lifeData: '1100/1980/3564',
};
const ARCANIST = {
  name: '法师',
  introduce: '你的队伍获得法术加成，【法师】获得更多。<br><br>己方队伍获得法术强度，【法师】获得更多。',
  level: {
    2: '<row>(2) 12% %i:scaleAP%，【法师】获得25% %i:scaleAP%</row>',
    4: '<row>(4) 18% %i:scaleAP%，【法师】获得50% %i:scaleAP%</row>',
    6: '<row>(6) 30% %i:scaleAP%，【法师】获得75% %i:scaleAP%</row>',
  },
  characterid: 'DA_Arcanist19',
  job_color_list: '2:1,4:2,6:3',
};
const GUINSOO = {
  type: '2',
  name: '鬼索的狂暴之刃',
  effect: '每秒获得7%可叠加的攻击速度。',
  formula: 'DA_Component_RecurveBow,DA_Component_NeedlesslyLargeRod',
  isShow: '1',
  englishName: 'DA_GuinsoosRageblade',
};
const RENEGADE = { name: '非主流', introduce: '', level: { 1: '<row>(1) 加成</row>' }, characterid: 'DA_Renegade19', race_color_list: '1:1' };
const OCEAN = { name: '海之歌', introduce: '', level: { 1: '<row>(1) 加成</row>' }, characterid: 'DA_OceanSong19', race_color_list: '1:1' };

const st = {
  version: '16.24',
  season: '2026.S19',
  time: 'x',
  chess: { data: [GRAVES, { displayName: '无名', price: '1' }] },
  race: { data: [OCEAN] },
  job: { data: [ARCANIST, RENEGADE] },
  equip: { data: [GUINSOO, { ...GUINSOO, englishName: 'DA_NotInDD', name: '没有', effect: '无' }] },
  hex: { data: {} },
};
const dd = {
  version: '16.24.1',
  champs: ['DA_Graves19'],
  traits: ['DA_Arcanist19', 'DA_Renegade19', 'DA_OceanSong19'],
  items: ['DA_GuinsoosRageblade'],
  augments: [],
};
const header = { patch: '16.24', set: 19, ddVersion: '16.24.1', fetchedAt: '2026-12-13T00:00:00.000Z' };
const locale = (lang) => ({
  champs: { DA_Graves19: `Graves-${lang}` },
  traits: { DA_Arcanist19: `Arcanist-${lang}`, DA_Renegade19: `Renegade-${lang}`, DA_OceanSong19: `OceanSong-${lang}` },
  items: { DA_GuinsoosRageblade: `Guinsoo-${lang}` },
  augments: {},
});
const locales = Object.fromEntries(LANGS.map((l) => [l, locale(l)]));

test('cleanMarkup: bold brackets, line breaks, icons, unknown tags', () => {
  assert.equal(cleanMarkup('获得【护甲】和【魔抗】，【爆发】'), '获得%i:scaleArmor%和%i:scaleMR%，<tftbold>爆发</tftbold>');
  assert.equal(cleanMarkup('a<br />b<BR/><br><br><br>c'), 'a<br>b<br><br>c');
  assert.equal(cleanMarkup('<tftbold>AP</tftbold> 和 <tftbold>AD</tftbold> 和 <tftbold>暴击</tftbold>'), '%i:scaleAP% 和 %i:scaleAD% 和 <tftbold>暴击</tftbold>');
  assert.equal(cleanMarkup('<font color="red">红</font>字&nbsp;<TFTCurveTable x="1"/>%i:scaleDA%'), '红字 %i:scaleDA%');
  assert.equal(cleanMarkup('<keyword>X</keyword>'), '<tftbold>X</tftbold>');
  assert.equal(cleanMarkup(null), '');
});

test('extract and fill: numbers and names round trip', () => {
  const idx = nameIndex([['格雷福斯', 'champs', 'DA_Graves19'], ['非主流', 'traits', 'DA_Renegade19']]);
  const text = '<tftbold>非主流</tftbold>弈子获得125%攻击速度，每发造成47/70/360物理伤害，格雷福斯再获得2。';
  const { template, numbers, names } = extract(text, idx);
  assert.equal(template, '<tftbold>⟪0⟫</tftbold>弈子获得⟦0⟧%攻击速度，每发造成⟦1⟧物理伤害，⟪1⟫再获得⟦2⟧。');
  assert.deepEqual(numbers, ['125', '47/70/360', '2']);
  assert.deepEqual(names, ['非主流', '格雷福斯']);
  assert.equal(fill(template, numbers, names), text);
  assert.equal(fill('⟪1⟫ ⟦0⟧', ['9'], ['a', 'b'], (n) => n.toUpperCase()), 'B 9');
  // icons keep their digits out of the numbers
  assert.deepEqual(extract('获得12% %i:scaleAP%').numbers, ['12']);
  // the damage type "true damage" is a trait name but only a word outside brackets
  const t = nameIndex([['真实伤害', 'traits', 'DA_TrueDamage19']]);
  assert.equal(extract('造成真实伤害', t).template, '造成真实伤害');
  assert.equal(extract('<tftbold>真实伤害</tftbold>', t).template, '<tftbold>⟪0⟫</tftbold>');
});

test('checkTranslation compares placeholders, icons and tags as multisets', () => {
  const src = '<tftbold>⟪0⟫</tftbold>获得⟦0⟧%%i:scaleAP%<br>⟦1⟧';
  assert.deepEqual(checkTranslation(src, '<br>⟦1⟧ <tftbold>⟪0⟫</tftbold> gets ⟦0⟧%%i:scaleAP%'), []);
  assert.ok(checkTranslation(src, '<tftbold>⟪0⟫</tftbold> ⟦0⟧%%i:scaleAP%<br>').length, 'missing number');
  assert.ok(checkTranslation(src, '<tftbold>⟪0⟫</tftbold> ⟦0⟧⟦0⟧%%i:scaleAP%<br>⟦1⟧').length, 'repeated number');
  assert.ok(checkTranslation(src, '<tftbold>⟪0⟫ ⟦0⟧%%i:scaleAP%<br>⟦1⟧').length, 'unclosed bold');
  assert.ok(checkTranslation(src, '<tftbold>⟪0⟫</tftbold> ⟦0⟧%<br>⟦1⟧').length, 'missing icon');
  assert.ok(checkTranslation(src, '<tftbold>⟪0⟫</tftbold> ⟦0⟧%%i:scaleAP%<br>⟦1⟧<i>').length, 'stray tag');
  assert.ok(checkTranslation('a', `a ${String.fromCharCode(0x2014)} b`).includes('em dash'));
  assert.deepEqual(checkTranslation('a', ''), ['empty']);
});

test('trait text keeps the first wording and the rows apart', () => {
  assert.equal(traitText(ARCANIST.introduce), '你的队伍获得法术加成，<tftbold>法师</tftbold>获得更多。');
  assert.equal(breakpointText(ARCANIST.level[2]), '12% %i:scaleAP%，<tftbold>法师</tftbold>获得25% %i:scaleAP%');
  // two paragraphs that are not alike are both kept
  const two = '获得大量护甲并嘲讽附近的敌人。<br><br>战斗开始时召唤三只蜘蛛在身边游走。';
  assert.equal(firstVersion(two), two);
  // a trait row that repeats its own wording: the rows block and the (N) tail are dropped
  assert.equal(traitText('<row>(2) 行</row>前面的话(2)后面'), '前面的话');
});

test('parseItemStats: units of the published stats', () => {
  assert.deepEqual(parseItemStats({ AD: 0.35, CritChance: 35, AP: 35, Armor: 20, MagicResist: 20, Health: 150, ManaRegen: 1, AS: 10, SomethingElse: 4 }), {
    ad: 35,
    crit: 35,
    ap: 35,
    armor: 20,
    mr: 20,
    hp: 150,
    mana: 1,
    as: 10,
  });
  assert.deepEqual(parseItemStats({}), {});
  assert.deepEqual(parseItemStats(undefined), {});
  assert.deepEqual(cdragonNames('DA_Component_BFSword'), ['TFT_Item_Component_BFSword', 'TFT_Item_BFSword']);
});

test('sharedTexts: warns about one text on two items unless the official texts agree', () => {
  const items = {
    DA_A: { kind: 'item', text: '同一段' },
    DA_B: { kind: 'item', text: '同一段' },
    DA_Emblem1: { kind: 'emblem', text: '同一段' },
    DA_RadiantA: { kind: 'radiant', text: '同一段' },
    DA_C: { kind: 'item', text: '不同' },
  };
  assert.equal(sharedTexts(items, { DA_A: 'x', DA_B: 'y' }).length, 1);
  assert.match(sharedTexts(items, {})[0], /DA_A, DA_B/);
  assert.deepEqual(sharedTexts(items, { DA_A: 'same', DA_B: 'same' }), []);
});

test('ddItemId: exact id, or the only id with one more digit', () => {
  assert.equal(ddItemId('DA_X', new Set(['DA_X'])), 'DA_X');
  assert.equal(ddItemId('DA_Prodigy19_Emblem', new Set(['DA_Prodigy19_Emblem2'])), 'DA_Prodigy19_Emblem2');
  assert.equal(ddItemId('DA_Y', new Set(['DA_Z'])), null);
});

test('zhModel: units, traits and items of the samples; what Data Dragon lacks is skipped and counted', () => {
  const m = zhModel(st, dd, new Map([['TFT_Item_GuinsoosRageblade', { effects: { AP: 10, AS: 10 }, desc: 'x' }]]));
  assert.deepEqual(Object.keys(m.units), ['DA_Graves19']);
  const g = m.units.DA_Graves19;
  assert.equal(g.cost, 4);
  assert.deepEqual(g.traits, ['DA_OceanSong19', 'DA_Renegade19']);
  assert.deepEqual(g.stats.hp, [1100, 1980, 3564]);
  assert.deepEqual(g.stats.ad, [85, 128, 191]);
  assert.deepEqual(g.stats.mana, [0, 30]);
  assert.equal(g.stats.critDamage, 140);
  assert.match(g.ability.text, /47\/70\/360/);
  assert.equal(m.skipped.units.length, 1);
  const a = m.traits.DA_Arcanist19;
  assert.equal(a.kind, 'class');
  assert.deepEqual(a.breakpoints.map((b) => [b.count, b.style]), [[2, 'bronze'], [4, 'silver'], [6, 'gold']]);
  assert.equal(m.traits.DA_Renegade19.kind, 'unique', 'one step is a unique trait');
  assert.equal(m.traits.DA_Renegade19.breakpoints[0].text, '加成');
  assert.deepEqual(Object.keys(m.items), ['DA_GuinsoosRageblade']);
  assert.deepEqual(m.items.DA_GuinsoosRageblade.recipe, ['DA_Component_RecurveBow', 'DA_Component_NeedlesslyLargeRod']);
  assert.deepEqual(m.items.DA_GuinsoosRageblade.stats, { ap: 10, as: 10 });
  assert.deepEqual(m.skipped.items, ['DA_NotInDD']);
});

test('buildFiles: eight files, names from Data Dragon, translated through the memory, missing counted', () => {
  const m = zhModel(st, dd);
  const none = Object.fromEntries(TRANSLATED.map((l) => [l, {}]));
  const bare = buildFiles(m, header, locales, none);
  assert.deepEqual(Object.keys(bare.files).sort(), [...LANGS].sort());
  assert.equal(bare.files.zh.translated, false);
  assert.equal(bare.files.zh.missing, 0);
  assert.equal(bare.files.en.units.DA_Graves19.name, 'Graves-en');
  assert.ok(bare.files.en.missing > 0);
  assert.match(bare.files.en.units.DA_Graves19.ability.text, /47\/70\/360/, 'the Chinese text stays, numbers filled, until translated');
  // translate every template: missing 0 and the numbers and names land in the translation
  const memories = Object.fromEntries(TRANSLATED.map((l) => [l, Object.fromEntries([...templatesOf(m)].map(([sha, zh]) => [sha, { zh, t: zh.replace(/[\u4e00-\u9fff]+/g, (w) => w) + ` [${l}]` }]))]));
  const done = buildFiles(m, header, locales, memories);
  for (const l of TRANSLATED) assert.equal(done.files[l].missing, 0, l);
  assert.match(done.files.ko.units.DA_Graves19.ability.text, /\[ko\]$/);
  assert.equal(done.report.units, 1);
  assert.equal(done.report.itemsWithStats, 0);
  assert.deepEqual(Object.keys(done.files.en.units.DA_Graves19).sort(), ['ability', 'cost', 'name', 'role', 'stats', 'traits']);
});

test('zhModel: a unit Tencent spells differently is under its Data Dragon id', () => {
  const renamed = { ...st, season: '2026.S19', chess: { ...st.chess, data: st.chess.data.map((c) => (c.hero_EN_name === 'DA_Graves19' ? { ...c, hero_EN_name: 'DA_19_Graves' } : c)) } };
  assert.deepEqual(zhModel(renamed, dd).units, zhModel(st, dd).units);
});

test('buildRefs with replaceable fetchers', async () => {
  const { files, report } = await buildRefs(st, dd, header, {
    fetchLocale: async (v, loc) => locales[Object.entries({ en: 'en_US', es: 'es_ES', fr: 'fr_FR', ja: 'ja_JP', ko: 'ko_KR', ru: 'ru_RU', zh: 'zh_CN', zh_tw: 'zh_TW' }).find(([, x]) => x === loc)[0]],
    fetchItems: async () => {
      throw new Error('offline');
    },
    memory: () => ({}),
    log: () => {},
  });
  assert.equal(Object.keys(files).length, 8);
  assert.equal(files.en.staticVersion, '16.24');
  assert.equal(report.items, 1);
});

test('the translation memory covers every language and passes the placeholder check', () => {
  for (const lang of TRANSLATED) {
    const mem = loadMemory(lang, I18N_DIR);
    const entries = Object.entries(mem);
    assert.ok(entries.length > 300, `${lang}: ${entries.length} entries`);
    for (const [sha, { zh, t }] of entries) {
      assert.equal(sha1(zh), sha, `${lang}: key is the template's sha1`);
      assert.deepEqual(checkTranslation(zh, t), [], `${lang}: ${zh}`);
    }
  }
});

test('missingFor lists templates without a (valid) translation', () => {
  const m = zhModel(st, dd);
  const all = missingFor(m, 'en', {});
  assert.equal(Object.keys(all).length, templatesOf(m).size);
  const [sha, zh] = [...templatesOf(m)][0];
  const bad = { [sha]: { zh, t: '' } };
  assert.ok(sha in missingFor(m, 'en', bad));
  assert.ok(!(sha in missingFor(m, 'en', { [sha]: { zh, t: zh } })));
});

test('writeBranch lists the reference files, compares them and carries them over', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ref-'));
  try {
    const m = zhModel(st, dd);
    const none = Object.fromEntries(TRANSLATED.map((l) => [l, {}]));
    const { files: ref } = buildFiles(m, header, locales, none);
    const hdr = { patch: '16.24', set: 19, ddVersion: '16.24.1', statDate: '2026-12-12', fetchedAt: header.fetchedAt };
    const out1 = path.join(tmp, 'out1');
    const r1 = writeBranch(out1, null, hdr, {}, Date.parse(header.fetchedAt), { ref });
    assert.deepEqual(Object.keys(r1.index.patches[0].ref).sort(), [...LANGS].sort());
    assert.deepEqual(r1.index.patches[0].ref.en, { file: '16.24/ref/en.json', missing: ref.en.missing });
    assert.ok(fs.existsSync(path.join(out1, '16.24/ref/zh_tw.json')));
    // the same files a minute later: unchanged; a changed file: changed
    const later = Date.parse(header.fetchedAt) + 60_000;
    const out2 = path.join(tmp, 'out2');
    assert.equal(writeBranch(out2, out1, { ...hdr, fetchedAt: new Date(later).toISOString() }, {}, later, { ref: Object.fromEntries(Object.entries(ref).map(([l, f]) => [l, { ...f, fetchedAt: 'later' }])) }).changed, false);
    const out3 = path.join(tmp, 'out3');
    assert.equal(writeBranch(out3, out1, hdr, {}, later, { ref: { ...ref, en: { ...ref.en, missing: 99 } } }).changed, true);
    // a run without reference files keeps the previous ones
    const out4 = path.join(tmp, 'out4');
    const r4 = writeBranch(out4, out1, hdr, {}, later, {});
    assert.ok(fs.existsSync(path.join(out4, '16.24/ref/ko.json')));
    assert.equal(r4.index.patches[0].ref.ko.file, '16.24/ref/ko.json');
    // the older patch carries its entries over
    const out5 = path.join(tmp, 'out5');
    const r5 = writeBranch(out5, out1, { ...hdr, patch: '16.25' }, {}, later, {});
    assert.equal(r5.index.patches.find((p) => p.patch === '16.24').ref.ja.file, '16.24/ref/ja.json');
    assert.equal(r5.index.patches.find((p) => p.patch === '16.25').ref, undefined);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
