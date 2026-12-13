// Probes Riot's TFT API with the real key and reports what the ingest can rely on: ladder sizes,
// rate limits, and the shape of match payloads (versions, queues, field names, ids against
// Data Dragon). Run once on Actions (tft-riot.yml, mode probe).
//
//   RIOT_API_KEY=... node probe-riot.mjs [--regions kr,euw1,na1] [--matches 5]
//
// One JSON report goes to stdout. It holds counts, field names and Data Dragon style ids only:
// no player id, name or key, because the Actions log is public. Exits 1 when the key is rejected.

import { createClient, patchOfGameVersion, REGIONS, RiotError } from './riot.mjs';
import { dataDragon } from './dd.mjs';
import { TIERS } from './riot-ingest.mjs';

const argv = process.argv.slice(2);
const opt = (name, d) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : d;
};
const regions = opt('regions', 'kr,euw1,na1').split(',').map((r) => r.trim().toLowerCase());
const wanted = Number(opt('matches', '5'));

const rawKey = process.env.RIOT_API_KEY || '';
const key = rawKey.trim();
if (!key) {
  console.error('RIOT_API_KEY is not set');
  process.exit(1);
}

const limits = new Map(); // host -> { app, method } header strings (no secrets in them)
const baseFetch = globalThis.fetch;
const spy = async (url, init) => {
  const res = await baseFetch(url, init);
  const host = new URL(url).host;
  const l = limits.get(host) || {};
  l.app = res.headers.get('x-app-rate-limit') || l.app;
  (l.method ||= {})[url.includes('/by-puuid/') ? 'match ids' : url.includes('/matches/') ? 'match' : 'ladder'] = res.headers.get('x-method-rate-limit');
  limits.set(host, l);
  return res;
};
const client = createClient({ key, fetch: spy });

const uniq = (a) => [...new Set(a)];
const count = (a) => a.reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {});
const keysOf = (objs) => uniq(objs.flatMap((o) => Object.keys(o || {}))).sort();

function compare(seen, known) {
  const ids = uniq(seen.filter((x) => typeof x === 'string'));
  const set = new Set(known);
  const missing = ids.filter((x) => !set.has(x));
  return { distinct: ids.length, inDataDragon: ids.length - missing.length, notInDataDragon: missing.slice(0, 20) };
}

/**
 * What the key may call, to tell a wrong key (every call 403) from a key whose product does not
 * cover TFT (League answers, TFT 403). Prints status codes and Riot's error text only, never the
 * key: of the key itself only whether it looks like one.
 */
async function keyCheck() {
  const calls = {
    lolStatus: 'https://na1.api.riotgames.com/lol/status/v4/platform-data',
    tftStatus: 'https://na1.api.riotgames.com/tft/status/v1/platform-data',
    tftLadder: 'https://na1.api.riotgames.com/tft/league/v1/challenger',
  };
  const out = { keyShape: { riotPrefix: key.startsWith('RGAPI-'), pastedClean: rawKey === key, uuidLength: key.length === 42 } };
  for (const [name, url] of Object.entries(calls)) {
    try {
      const res = await baseFetch(url, { headers: { 'X-Riot-Token': key }, signal: AbortSignal.timeout(30_000) });
      const body = res.ok ? null : await res.json().catch(() => null);
      out[name] = { status: res.status, ...(body?.status?.message && { message: body.status.message }) };
    } catch (e) {
      out[name] = { error: e?.name || 'Error' };
    }
  }
  return out;
}

const dd = await dataDragon();
const report = { dataDragon: dd.version, keyCheck: await keyCheck(), regions: {} };
let rejected = false;

for (const region of regions) {
  const r = (report.regions[region] = {});
  try {
    const ladders = {};
    const seeds = [];
    for (const tier of TIERS) {
      const entries = await client.ladder(region, tier);
      ladders[tier] = entries.length;
      seeds.push(...entries);
    }
    r.ladders = ladders;

    const since = Math.floor(Date.now() / 1000) - 3 * 86400;
    const ids = [];
    r.seedsTried = 0;
    for (const s of [seeds[0], seeds[Math.floor(seeds.length / 2)]].filter(Boolean)) {
      r.seedsTried++;
      ids.push(...(await client.matchIds(region, s.puuid, { startTime: since, count: 20 })));
    }
    const pick = uniq(ids).slice(0, wanted);
    r.idsListed = ids.length;

    const matches = [];
    for (const id of pick) {
      const m = await client.match(region, id);
      if (m) matches.push(m);
    }
    const infos = matches.map((m) => m.info || {});
    const parts = infos.flatMap((i) => i.participants || []);
    const units = parts.flatMap((p) => p.units || []);
    const traits = parts.flatMap((p) => p.traits || []);
    const items = units.flatMap((u) => u.itemNames || []);
    const augs = parts.flatMap((p) => p.augments || []);
    r.matches = {
      fetched: matches.length,
      gameVersions: uniq(infos.map((i) => i.game_version)),
      patches: uniq(infos.map((i) => patchOfGameVersion(i.game_version))),
      queueIds: count(infos.map((i) => i.queue_id)),
      setNumbers: count(infos.map((i) => i.tft_set_number)),
      gameTypes: count(infos.map((i) => i.tft_game_type)),
      infoFields: keysOf(infos),
      participantFields: keysOf(parts),
      traitFields: keysOf(traits),
      unitFields: keysOf(units),
      hasAugments: parts.some((p) => Array.isArray(p.augments)),
      augmentCounts: count(parts.map((p) => (Array.isArray(p.augments) ? p.augments.length : 'none'))),
      samples: {
        units: uniq(units.map((u) => u.character_id)).slice(0, 15),
        traits: uniq(traits.map((t) => t.name)).slice(0, 15),
        items: uniq(items).slice(0, 15),
        augments: uniq(augs).slice(0, 15),
      },
      dataDragon: {
        units: compare(units.map((u) => u.character_id), dd.champs),
        traits: compare(traits.map((t) => t.name), dd.traits),
        items: compare(items, dd.items),
        augments: compare(augs, dd.augments),
      },
    };
  } catch (e) {
    r.error = e instanceof RiotError ? e.message : `${e?.name || 'Error'}`;
    if (e?.fatal) rejected = true;
  }
}

for (const [region, def] of Object.entries(REGIONS)) {
  if (!report.regions[region]) continue;
  report.regions[region].limits = { platform: limits.get(new URL(def.platform).host) || null, regional: limits.get(new URL(def.regional).host) || null };
}

console.log(JSON.stringify(report, null, 2));
if (rejected) {
  console.error('RIOT_API_KEY was rejected');
  process.exit(1);
}
