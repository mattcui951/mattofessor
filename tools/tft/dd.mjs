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
