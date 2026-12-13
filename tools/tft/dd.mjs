// Riot's TFT Data Dragon: the ids every published file uses, and the version the app loads
// pictures and names from.

const BASE = 'https://ddragon.leagueoflegends.com';

async function json(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

/** The latest Data Dragon version and its TFT ids (units, traits, items, augments). */
export async function dataDragon() {
  const version = (await json(`${BASE}/api/versions.json`))[0];
  const get = async (f) => Object.keys((await json(`${BASE}/cdn/${version}/data/en_US/${f}.json`)).data);
  const [champs, traits, items, augments] = await Promise.all(['tft-champion', 'tft-trait', 'tft-item', 'tft-augments'].map(get));
  return { version, champs, traits, items, augments };
}

/** `16.24.1` to `16.24`. */
export const patchOf = (version) => version.split('.').slice(0, 2).join('.');

/** Data Dragon locales of the reference files, by the app's language code. */
export const DD_LOCALES = { en: 'en_US', es: 'es_ES', fr: 'fr_FR', ja: 'ja_JP', ko: 'ko_KR', ru: 'ru_RU', zh: 'zh_CN', zh_tw: 'zh_TW' };

/**
 * Names (and augment descriptions) of one locale: `{ champs: {id: name}, traits, items, augments: {id: {name, description}} }`.
 */
export async function ddLocale(version, locale) {
  const get = async (f) => (await json(`${BASE}/cdn/${version}/data/${locale}/${f}.json`)).data;
  const [champs, traits, items, augments] = await Promise.all(['tft-champion', 'tft-trait', 'tft-item', 'tft-augments'].map(get));
  const names = (o) => Object.fromEntries(Object.entries(o).map(([id, v]) => [id, v.name]));
  return {
    champs: names(champs),
    traits: names(traits),
    items: names(items),
    augments: Object.fromEntries(Object.entries(augments).map(([id, v]) => [id, { name: v.name, description: v.description || '' }])),
  };
}
