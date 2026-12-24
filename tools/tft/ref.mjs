// The TFT reference files (`<patch>/ref/<lang>.json`): what every unit, trait, item and augment of
// the set does, with its numbers, in eight languages. Format: docs/tft-ref-format.md.
//
//   node ref.mjs --out <dir>                 build the files of the current patch into <dir>
//   node ref.mjs --missing <lang>            print the templates of <lang> that have no translation
//   node ref.mjs --all-missing <dir>         write <dir>/<lang>.json with every language's missing templates
//
// Sources: Tencent's static data (Chinese text and all numbers), Data Dragon (names in every
// language and the augments' text), CommunityDragon (item base stats), and the translation memory in
// ref-i18n/<lang>.json (Mattofessor's translations of the Chinese text).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as cn from './cn.mjs';
import { dataDragon, ddLocale, DD_LOCALES } from './dd.mjs';
import { staticLookups, STYLE, AUGMENT_TIER } from './stats.mjs';

export const REF_SCHEMA = 1;
export const LANGS = Object.keys(DD_LOCALES);
/** Languages with a translation memory (zh is Tencent's own text). */
export const TRANSLATED = LANGS.filter((l) => l !== 'zh');
export const I18N_DIR = new URL('./ref-i18n/', import.meta.url);

// ---- markup ----------------------------------------------------------------------------

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
/** A bold word that is only a stat's abbreviation is that stat's icon (Tencent writes 【AP】 and `<tftbold>HP</tftbold>`). */
const STAT_ICON = { AD: 'scaleAD', AP: 'scaleAP', AS: 'scaleAS', HP: 'scaleHealth', MR: 'scaleMR', 护甲: 'scaleArmor', 魔抗: 'scaleMR', 暴击: 'scaleCrit' };

/**
 * Tencent's (and Data Dragon's) markup to the file's: `<br>`, `%i:scale..%` icons and
 * `<tftbold>` only. 【X】 and `<keyword>` become bold, every other tag is dropped, entities decoded.
 */
export function cleanMarkup(raw) {
  let s = String(raw ?? '')
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m])
    .replace(/<br\s*\/?>/gi, '<br>')
    .replace(/<(\/?)(?:keyword|colorRadiant)>/gi, '<$1tftbold>')
    .replace(/【([^】]*)】/g, (m, k) => (STAT_ICON[k] ? `%i:${STAT_ICON[k]}%` : `<tftbold>${k}</tftbold>`))
    .replace(/<TFTCurveTable[^>]*\/>/gi, '')
    .replace(/<(?!\/?(?:br|tftbold)\b)[^>]*>/gi, '')
    .replace(/<tftbold>\s*(AD|AP|AS|HP|MR)\s*<\/tftbold>/g, (m, k) => `%i:${STAT_ICON[k]}%`)
    .replace(/<tftbold>\s*<\/tftbold>/g, '');
  s = s
    .replace(/\s+/g, ' ')
    .replace(/ ?<br> ?/g, '<br>')
    .replace(/(?:<br>){3,}/g, '<br><br>')
    .replace(/^(?:<br>| )+|(?:<br>| )+$/g, '');
  return s;
}

export const bigrams = (s) => {
  const t = s.replace(/<[^>]*>|%i:[^%]*%|[\s\d%.,，。！？、：；()（）《》“”"'‘’\-/·]/g, '');
  const m = new Map();
  for (let i = 0; i + 1 < t.length; i++) m.set(t.slice(i, i + 2), (m.get(t.slice(i, i + 2)) || 0) + 1);
  return m;
};
export const dice = (a, b) => {
  let inter = 0;
  let na = 0;
  let nb = 0;
  for (const v of a.values()) na += v;
  for (const v of b.values()) nb += v;
  for (const [k, v] of a) inter += Math.min(v, b.get(k) || 0);
  return na + nb ? (2 * inter) / (na + nb) : 0;
};

/**
 * Tencent writes most trait texts twice, in two wordings (its own, and the client's original with
 * numbers missing), as paragraphs one after the other. Returns the paragraphs of the first wording:
 * the split where the two halves are most alike, when they are alike enough.
 */
export function firstVersion(clean, minSimilarity = 0.2) {
  const ps = clean.split('<br><br>').filter((p) => p.trim());
  if (ps.length < 2) return ps.join('<br><br>');
  let best = { k: ps.length, s: 0 };
  for (let k = 1; k < ps.length; k++) {
    const s = dice(bigrams(ps.slice(0, k).join('')), bigrams(ps.slice(k).join('')));
    if (s >= best.s) best = { k, s };
  }
  return ps.slice(0, best.s >= minSimilarity ? best.k : ps.length).join('<br><br>');
}

/** A trait's own text from Tencent's `introduce` (breakpoint rows and the second wording removed). */
export function traitText(introduce) {
  let s = String(introduce ?? '').replace(/<row>[\s\S]*?<\/row>/g, '');
  const m = s.search(/\(\d*\)/);
  s = m > 0 ? s.slice(0, m) : s.replace(/^\s*\(\d*\)\s*/, '');
  return firstVersion(cleanMarkup(s));
}

/** A breakpoint's text from Tencent's `level` row: `<row>(2) text</row>`. */
export function breakpointText(row) {
  return firstVersion(cleanMarkup(String(row ?? '').replace(/<\/?row>/g, '').replace(/^\s*\(\d*\)\s*/, '')));
}

// ---- templates ---------------------------------------------------------------------------

const NUM = /\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)*/g;
const NUM_OPEN = '⟦'; // ⟦
const NUM_CLOSE = '⟧'; // ⟧
const NAME_OPEN = '⟪'; // ⟪
const NAME_CLOSE = '⟫'; // ⟫
/** Words that are a trait's name and also ordinary words of the game (damage types): not taken as the trait outside 【】. */
const PLAIN_WORDS = new Set(['真实伤害']);
const re = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The names a text may mention: Chinese name to `{ type, id }` (type `champs`, `traits`, `items` or
 * `augments`), and a pattern for names in the text outside 【】 (only names of 3+ characters: a
 * shorter one is too often an ordinary word).
 */
export function nameIndex(entries) {
  const map = new Map();
  for (const [zh, type, id] of entries) if (zh && !map.has(zh)) map.set(zh, { type, id });
  const long = [...map.keys()].filter((n) => [...n].length >= 3).sort((a, b) => b.length - a.length);
  return { map, re: long.length ? new RegExp(long.map(re).join('|'), 'g') : null };
}

/**
 * A text to its template: names of units, traits and items become `⟪0⟫`, `⟪1⟫`... and number groups
 * (`47/70/360`, `125`, `0.5`) become `⟦0⟧`, `⟦1⟧`... each in order of appearance, so one template
 * serves every unit, trait or item that differs only in them. `numbers` are the groups, `names` the
 * Chinese names. A name outside 【】 is taken only when it is not in `PLAIN_WORDS`.
 */
export function extract(text, idx = { map: new Map(), re: null }) {
  const icons = [];
  let s = text.replace(/%i:[A-Za-z0-9_]+%/g, (m) => `\u0001${icons.push(m) - 1}\u0002`);
  const names = [];
  const mark = (n) => `\u0003${names.push(n) - 1}\u0004`;
  s = s.replace(/<tftbold>([^<]*)<\/tftbold>/g, (m, n) => (idx.map.has(n) ? `<tftbold>${mark(n)}</tftbold>` : m));
  const keep = /(<[^>]*>|[\u0001\u0003]\d+[\u0002\u0004])/;
  if (idx.re) s = s.split(keep).map((p, i) => (i % 2 ? p : p.replace(idx.re, (n) => (PLAIN_WORDS.has(n) ? n : mark(n))))).join('');
  const numbers = [];
  s = s.split(keep).map((p, i) => (i % 2 ? p : p.replace(NUM, (m) => `${NUM_OPEN}${numbers.push(m) - 1}${NUM_CLOSE}`))).join('');
  s = s.replace(/\u0001(\d+)\u0002/g, (m, i) => icons[+i]);
  // Names are numbered by where they stand now (the two passes above found them out of order).
  const order = [];
  s = s.replace(/\u0003(\d+)\u0004/g, (m, i) => `${NAME_OPEN}${order.push(names[+i]) - 1}${NAME_CLOSE}`);
  return { template: s, numbers, names: order };
}

/** Numbers and names back into a template or its translation. `nameFor` maps a Chinese name. */
export function fill(t, numbers, names = [], nameFor = (n) => n) {
  return t
    .replace(new RegExp(`${NUM_OPEN}(\\d+)${NUM_CLOSE}`, 'g'), (m, i) => numbers[+i] ?? m)
    .replace(new RegExp(`${NAME_OPEN}(\\d+)${NAME_CLOSE}`, 'g'), (m, i) => (names[+i] === undefined ? m : nameFor(names[+i])));
}

export const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');

const TOKEN = new RegExp(`${NUM_OPEN}\\d+${NUM_CLOSE}|${NAME_OPEN}\\d+${NAME_CLOSE}|%i:[A-Za-z0-9_]+%|</?tftbold>|<br>`, 'g');
const tokens = (s) => (s.match(TOKEN) || []).sort();

/** What is wrong with a translation of a template (empty list: nothing). */
export function checkTranslation(template, t) {
  const problems = [];
  if (typeof t !== 'string' || !t.trim()) return ['empty'];
  const a = tokens(template);
  const b = tokens(t);
  const count = (list) => list.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
  const ca = count(a);
  const cb = count(b);
  for (const [k, n] of ca) if (cb.get(k) !== n) problems.push(`${k}: ${cb.get(k) || 0} in the translation, ${n} in the source`);
  for (const [k, n] of cb) if (!ca.has(k)) problems.push(`${k}: ${n} in the translation, not in the source`);
  if (/[<>]/.test(t.replace(TOKEN, ''))) problems.push('stray tag or angle bracket');
  if (t.includes(String.fromCharCode(0x2014))) problems.push('em dash');
  if (t !== t.trim()) problems.push('leading or trailing space');
  return problems;
}

/** The memory of one language: `{ sha1(template): { zh: template, t: translation } }`. */
export function loadMemory(lang, dir = I18N_DIR) {
  const file = new URL(`${lang}.json`, dir);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

// ---- item stats ----------------------------------------------------------------------------

/**
 * Plain stats of a CommunityDragon item's `effects`: `ad` and `ap` and `as` in percent (the game
 * stores the bonus AD as a fraction), the others flat. Anything else in `effects` is a variable of
 * the item's text, not a stat.
 */
export function parseItemStats(effects) {
  const e = effects || {};
  const out = {};
  const put = (key, v, scale = 1) => {
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) out[key] = Math.round(v * scale * 100) / 100;
  };
  put('ad', e.AD, 100);
  put('ap', e.AP);
  put('as', e.AS);
  put('hp', e.Health);
  put('armor', e.Armor);
  put('mr', e.MagicResist);
  put('mana', e.ManaRegen);
  put('crit', e.CritChance);
  return out;
}

/** CommunityDragon apiNames a Data Dragon item id may be: `DA_X` is `TFT_Item_X`, components `TFT_Item_Y` without `Component_`. */
export const cdragonNames = (id) => [id.replace(/^DA_/, 'TFT_Item_'), id.replace(/^DA_Component_/, 'TFT_Item_')];

// ---- the Chinese model ---------------------------------------------------------------------

/**
 * Items (not emblems, components or radiant versions of one another) that share exactly the same
 * effect text: Tencent's text can be wrong (a copied row). A group whose CommunityDragon texts agree
 * is a real shared text (Infinity Edge and Jeweled Gauntlet both just grant Precision): not reported.
 */
export function sharedTexts(items, cdDesc = {}) {
  const groups = new Map();
  for (const [id, i] of Object.entries(items)) {
    if (!i.text || i.kind === 'emblem' || i.kind === 'component' || i.kind === 'radiant') continue;
    const base = id.replace(/_?Radiant$/, '').replace(/^DA_Radiant/, 'DA_');
    const g = groups.get(i.text) ?? new Map();
    g.set(base, id);
    groups.set(i.text, g);
  }
  const out = [];
  for (const g of groups.values()) {
    if (g.size < 2) continue;
    const descs = [...g.values()].map((id) => cdDesc[id]);
    if (descs.every((d) => d && d === descs[0])) continue;
    out.push(`items share one effect text: ${[...g.values()].join(', ')}`);
  }
  return out;
}

/** Data Dragon's id of a Tencent item: the same, or with a one-digit suffix (`DA_Prodigy19_Emblem` is `DA_Prodigy19_Emblem2`). */
export function ddItemId(id, ids) {
  if (ids.has(id)) return id;
  const alt = [...ids].filter((x) => x.length === id.length + 1 && x.startsWith(id) && /\d$/.test(x));
  return alt.length === 1 ? alt[0] : null;
}

const arr = (v) => String(v ?? '').split('/').map(Number);
const lifeStats = (c) => {
  const hp = c.lifeData ? arr(c.lifeData) : [1, 2, 3].map((n) => Math.round(+c.life * (+c.lifeMag || 1) ** (n - 1)));
  const ad = c.attackData ? arr(c.attackData) : [1, 2, 3].map((n) => Math.round(+c.attack * (+c.attackMag || 1) ** (n - 1)));
  return { hp, ad };
};

/**
 * Everything the files say, in Chinese: units, traits, items and augments of Tencent's static data
 * that Data Dragon knows, with the numbers. `cd` maps CommunityDragon apiName to `effects`.
 */
export function zhModel(tencent, dd, cd = new Map()) {
  const { st } = cn.repairUnits(tencent, dd);
  const S = staticLookups(st, dd);
  const recipes = cn.recipes(st);
  const skipped = { units: [], traits: [], items: [], augments: [] };
  const units = {};
  for (const c of st.chess.data) {
    if (!c.hero_EN_name || !S.ddSets.champs.has(c.hero_EN_name)) {
      skipped.units.push(c.displayName || c.hero_EN_name || c.chessId);
      continue;
    }
    const { hp, ad } = lifeStats(c);
    units[c.hero_EN_name] = {
      cost: +c.price,
      traits: S.unitTraits(c.hero_EN_name),
      role: c.chessRole || '',
      stats: {
        hp,
        ad,
        armor: +c.armor,
        mr: +c.spellBlock,
        as: +c.attackSpeed,
        range: +c.attackRange,
        mana: [+c.startMagic, +c.magic],
        crit: +c.crit,
        ...(c.crit_damage && { critDamage: +c.crit_damage }),
      },
      ability: { name: c.skillName || '', text: cleanMarkup(c.skillIntroduce || c.skillDetail), icon: c.skillImage || c.originalImage || '' },
    };
  }

  const traits = {};
  const traitRows = [...st.race.data.map((t) => [t, 'origin']), ...st.job.data.map((t) => [t, 'class'])];
  for (const [t, kind] of traitRows) {
    if (!S.ddSets.traits.has(t.characterid)) {
      skipped.traits.push(t.name);
      continue;
    }
    const levels = Object.keys(t.level || {}).map(Number).sort((a, b) => a - b);
    const intro = String(t.introduce ?? '');
    traits[t.characterid] = {
      kind: /UniqueTrait/i.test(t.characterid) || levels.length <= 1 ? 'unique' : kind,
      text: traitText(intro),
      breakpoints: levels.map((count) => {
        const row = t.level[count];
        // A one-step trait repeats its whole text as the step's text: shown once.
        const same = String(row).trim() === intro.trim();
        return { count, style: S.traitStyle(t.characterid, count) ?? 'bronze', text: same ? '' : breakpointText(row) };
      }),
    };
  }

  const items = {};
  const cdDesc = {};
  for (const e of st.equip.data) {
    if (String(e.isShow) !== '1') continue;
    const id = ddItemId(e.englishName, S.ddSets.items);
    if (!id) {
      skipped.items.push(e.englishName);
      continue;
    }
    const cdItem = cdragonNames(id).map((n) => cd.get(n)).find(Boolean);
    cdDesc[id] = cdItem?.desc ?? null;
    items[id] = { kind: S.itemKind(e.englishName), recipe: recipes.get(e.englishName) || [], stats: parseItemStats(cdItem?.effects), text: cleanMarkup(e.effect) };
  }

  const augments = {};
  for (const [id, h] of S.hex) {
    if (!S.ddSets.augments.has(id)) {
      skipped.augments.push(id);
      continue;
    }
    augments[id] = { tier: AUGMENT_TIER[h.type] ?? null, text: cleanMarkup(h.description) };
  }

  // Names a text may mention, units first (a name that is both a unit's and an item's is the unit's).
  const entries = [];
  for (const c of st.chess.data) if (units[c.hero_EN_name]) entries.push([c.displayName, 'champs', c.hero_EN_name]);
  for (const [t] of traitRows) if (traits[t.characterid]) entries.push([t.name, 'traits', t.characterid]);
  for (const e of st.equip.data) {
    const id = ddItemId(e.englishName, S.ddSets.items);
    if (id && items[id]) entries.push([e.name, 'items', id]);
  }
  for (const [id, h] of S.hex) if (augments[id]) entries.push([h.name, 'augments', id]);
  return { units, traits, items, augments, skipped, warnings: sharedTexts(items, cdDesc), names: nameIndex(entries) };
}

// ---- one language's file ---------------------------------------------------------------------

/**
 * The file of one language from the Chinese model. `memory` is the language's translation memory
 * (null for zh), `names` Data Dragon's names in it, `augmentText(id)` the augment's text.
 * Texts without a translation stay Chinese and are counted in `missing`.
 */
export function buildLang(model, lang, header, { memory = null, names, augmentText, missingOut = null }) {
  let missing = 0;
  const nameFor = (zh) => {
    const hit = model.names.map.get(zh);
    return (hit && (hit.type === 'augments' ? names.augments[hit.id]?.name : names[hit.type]?.[hit.id])) || zh;
  };
  const text = (zh) => {
    if (!zh || !memory) return zh;
    const { template, numbers, names: zhNames } = extract(zh, model.names);
    const hit = memory[sha1(template)];
    if (hit?.t) return fill(hit.t, numbers, zhNames, nameFor);
    missing++;
    missingOut?.set(sha1(template), template);
    return fill(template, numbers, zhNames);
  };
  const byId = (o) => Object.keys(o).sort();
  const units = {};
  for (const id of Object.keys(model.units).sort((a, b) => model.units[a].cost - model.units[b].cost || a.localeCompare(b))) {
    const u = model.units[id];
    units[id] = {
      name: names.champs[id] || id,
      cost: u.cost,
      traits: u.traits,
      role: text(u.role),
      stats: u.stats,
      ability: { name: text(u.ability.name), text: text(u.ability.text), icon: u.ability.icon },
    };
  }
  const traits = {};
  for (const id of byId(model.traits)) {
    const t = model.traits[id];
    traits[id] = {
      name: names.traits[id] || id,
      kind: t.kind,
      text: text(t.text),
      breakpoints: t.breakpoints.map((b) => ({ count: b.count, style: b.style, text: text(b.text) })),
    };
  }
  const items = {};
  for (const id of byId(model.items)) {
    const i = model.items[id];
    items[id] = { name: names.items[id] || id, kind: i.kind, recipe: i.recipe, stats: i.stats, text: text(i.text) };
  }
  const augments = {};
  for (const id of byId(model.augments)) {
    const a = model.augments[id];
    augments[id] = { name: names.augments[id]?.name || id, tier: a.tier, text: augmentText(id, a) };
  }
  return {
    schema: REF_SCHEMA,
    patch: header.patch,
    set: header.set,
    lang,
    ddVersion: header.ddVersion,
    fetchedAt: header.fetchedAt,
    staticVersion: header.staticVersion,
    translated: lang !== 'zh',
    missing,
    units,
    traits,
    items,
    augments,
  };
}

/** Every template of the model (sha1 to template) that a translated language needs. */
export function templatesOf(model) {
  const out = new Map();
  const empty = { name: '', augments: {}, champs: {}, traits: {}, items: {} };
  // A language with an empty memory reports every text as missing.
  buildLang(model, 'x', {}, { memory: {}, names: empty, augmentText: () => '', missingOut: out });
  return out;
}

/**
 * The files of all languages. `locales` is `{ lang: ddLocale() }`, `memories` `{ lang: memory }`.
 * Returns `{ files: {lang: file}, report }`.
 */
export function buildFiles(model, header, locales, memories) {
  const files = {};
  for (const lang of LANGS) {
    const names = locales[lang];
    // Augments' official text, in the file's own language; Tencent's for zh.
    const augmentText = (id, a) => (lang === 'zh' ? a.text : cleanMarkup(names.augments[id]?.description));
    files[lang] = buildLang(model, lang, header, { memory: lang === 'zh' ? null : memories[lang] || {}, names, augmentText });
  }
  const f = files.en;
  const report = {
    units: Object.keys(f.units).length,
    traits: Object.keys(f.traits).length,
    items: Object.keys(f.items).length,
    itemsWithStats: Object.values(f.items).filter((i) => Object.keys(i.stats).length).length,
    augments: Object.keys(f.augments).length,
    missing: Object.fromEntries(TRANSLATED.map((l) => [l, files[l].missing])),
    skipped: model.skipped,
    warnings: model.warnings,
  };
  return { files, report };
}

// ---- fetching ---------------------------------------------------------------------------------

/** CommunityDragon's item list of a patch (`16.24`), as a map of apiName to `{ effects, desc }`. */
export async function cdragonItems(patch) {
  let last;
  for (const v of [patch, 'latest']) {
    try {
      const r = await fetch(`https://raw.communitydragon.org/${v}/cdragon/tft/en_us.json`, { signal: AbortSignal.timeout(120_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      return new Map((data.items || []).map((i) => [i.apiName, { effects: i.effects || {}, desc: i.desc ?? null }]));
    } catch (e) {
      last = new Error(`CommunityDragon ${v}: ${e.message}`);
    }
  }
  throw last;
}

/**
 * Builds the reference files of the patch Tencent and Data Dragon agree on. The fetchers are
 * replaceable for tests. Returns `{ files, report }`.
 */
export async function buildRefs(st, dd, header, { fetchLocale = ddLocale, fetchItems = cdragonItems, memory = (l) => loadMemory(l), log = () => {} } = {}) {
  const [cd, ...loc] = await Promise.all([
    fetchItems(header.patch).catch((e) => {
      log(`no item stats: ${e.message}`);
      return new Map();
    }),
    ...LANGS.map((l) => fetchLocale(dd.version, DD_LOCALES[l])),
  ]);
  const locales = Object.fromEntries(LANGS.map((l, i) => [l, loc[i]]));
  const model = zhModel(st, dd, cd);
  const memories = Object.fromEntries(TRANSLATED.map((l) => [l, memory(l)]));
  return buildFiles(model, { ...header, staticVersion: st.version }, locales, memories);
}

// ---- command line ----------------------------------------------------------------------------

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
};

async function liveModel() {
  const [st, dd] = await Promise.all([cn.staticData(), dataDragon()]);
  return { st, dd, model: zhModel(st, dd) };
}

/** Templates of `lang` that the memory does not translate (or translates wrongly), as `{ sha1: { zh } }`. */
export function missingFor(model, lang, memory = loadMemory(lang)) {
  const out = {};
  for (const [sha, template] of templatesOf(model)) {
    const hit = memory[sha];
    if (!hit?.t || checkTranslation(template, hit.t).length) out[sha] = { zh: template };
  }
  return out;
}

async function main() {
  if (arg('--missing')) {
    const lang = arg('--missing');
    if (!TRANSLATED.includes(lang)) throw new Error(`language ${lang}: one of ${TRANSLATED.join(', ')}`);
    const { model } = await liveModel();
    console.log(JSON.stringify(missingFor(model, lang), null, 1));
  } else if (arg('--all-missing')) {
    const dir = arg('--all-missing');
    fs.mkdirSync(dir, { recursive: true });
    const { model } = await liveModel();
    for (const lang of TRANSLATED) {
      const m = missingFor(model, lang);
      fs.writeFileSync(path.join(dir, `${lang}.json`), JSON.stringify(m, null, 1) + '\n');
      console.log(`${lang}: ${Object.keys(m).length} missing`);
    }
  } else if (arg('--out')) {
    const out = arg('--out');
    const [st, dd] = await Promise.all([cn.staticData(), dataDragon()]);
    const header = { patch: st.version, set: +String(st.season).split('.S')[1] || null, ddVersion: dd.version, fetchedAt: new Date().toISOString() };
    const { files, report } = await buildRefs(st, dd, header, { log: console.log });
    fs.mkdirSync(path.join(out, header.patch, 'ref'), { recursive: true });
    for (const [lang, f] of Object.entries(files)) fs.writeFileSync(path.join(out, header.patch, 'ref', `${lang}.json`), JSON.stringify(f) + '\n');
    console.log(JSON.stringify(report, null, 1));
  } else {
    throw new Error('usage: node ref.mjs --out <dir> | --missing <lang> | --all-missing <dir>');
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(new URL(import.meta.url)) === fs.realpathSync(process.argv[1])) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
