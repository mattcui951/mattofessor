// Collects ranked TFT matches of the top ladders (challenger, grandmaster, master) of KR, EUW1 and
// NA1 into a working tree of the private raw-data repository. Nothing is aggregated or published
// here, and the payloads hold player ids, so they never leave that repository.
//
//   node riot-ingest.mjs --store <dir> [--regions kr,euw1,na1] [--minutes 12] [--daily-cap 1500]
//                        [--share 0.6] [--lookback-days 3]
//
// Layout of <dir> (the workflow checks out only state/, seen/ and daily/; raw files are only added):
//   state/<region>.json   seeds (ladder players), a cursor into them and when each was last checked
//   seen/<region>.txt     `<matchId>\t<game time, epoch seconds>` for every match fetched (35 days)
//   daily/<region>.json   ranked matches stored today (UTC), against the daily cap
//   state/patches.json    `[{ patch, since }]`: when the job first saw Data Dragon on each patch
//   raw/<patch>/<region>/<YYYYMMDDTHHMMSSZ>.ndjson.gz   one file per region per run, one match a line
//
// Patches: Riot's match payloads no longer say which patch a game was on (`game_version` reads
// "TFT Unreal Version ?.?.?.?" since Set 19, seen 2026-12-13), so a game's patch is the one Data
// Dragon was on at the game's start, from state/patches.json. A patch reaches the regions over a
// day or so, so games of the first day after a boundary can be filed under the wrong patch; the
// aggregator should leave that day out. Each line also carries `ddPatch`, Data Dragon's patch when
// the game was fetched.
//
// Logs are public: they carry counts and reasons only, never a player id, name or the key.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createClient, patchOfGameVersion, REGIONS, RiotError } from './riot.mjs';
import { dataDragon, patchOf } from './dd.mjs';

export const TIERS = ['challenger', 'grandmaster', 'master'];
export const RANKED_QUEUE = 1100;
export const SEEDS_MAX_AGE_S = 24 * 3600;
export const SEEN_KEEP_S = 35 * 24 * 3600;
const MAX_ERRORS = 20;

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};
const writeFile = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
};

/**
 * Adds Data Dragon's current patch to state/patches.json when it is new, and returns the list. The
 * first patch ever recorded counts from the start of time: the job has nothing older to tell apart.
 */
export function notePatch(store, ddPatch, nowS) {
  const file = path.join(store, 'state', 'patches.json');
  const list = readJson(file, []);
  if (ddPatch && list.at(-1)?.patch !== ddPatch) {
    list.push({ patch: ddPatch, since: list.length ? nowS : 0 });
    writeFile(file, JSON.stringify(list, null, 1) + '\n');
  }
  return list;
}

/** The patch a game started on (epoch seconds), from notePatch's list. */
export const patchAt = (patches, gameS) => [...patches].reverse().find((p) => p.since <= gameS)?.patch ?? null;

/** `20261201T120000Z` */
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

function loadSeen(file, nowS) {
  const seen = new Map();
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    /* first run */
  }
  for (const line of text.split('\n')) {
    const [id, t] = line.split('\t');
    if (id && nowS - Number(t) <= SEEN_KEEP_S) seen.set(id, Number(t));
  }
  return seen;
}

async function refreshSeeds(client, region, state, nowS, log) {
  const seeds = [];
  for (const tier of TIERS) seeds.push(...(await client.ladder(region, tier)));
  const live = new Set(seeds.map((s) => s.puuid));
  const checked = Object.fromEntries(Object.entries(state.checked || {}).filter(([p]) => live.has(p)));
  log(`${region}: ladders refreshed, ${seeds.length} players`);
  return { seedsAt: new Date(nowS * 1000).toISOString(), seeds, cursor: state.cursor < seeds.length ? state.cursor : 0, checked };
}

/** One region: walk the seeds from the cursor until the budget, the daily cap or the 429 limit says stop. */
async function runRegion({ client, region, store, startMs, deadlineMs, dailyCap, lookbackDays, now, log, ddPatch, patches }) {
  const nowS = () => Math.floor(now() / 1000);
  const t0 = nowS();
  const stateFile = path.join(store, 'state', `${region}.json`);
  const seenFile = path.join(store, 'seen', `${region}.txt`);
  const dailyFile = path.join(store, 'daily', `${region}.json`);
  let state = { seedsAt: null, seeds: [], cursor: 0, checked: {}, ...readJson(stateFile, {}) };
  const seen = loadSeen(seenFile, t0);
  const today = new Date(startMs).toISOString().slice(0, 10);
  const daily = readJson(dailyFile, null);
  const stored0 = daily?.date === today ? daily.count : 0;

  const c = { checked: 0, ids: 0, fetched: 0, stored: 0, skipped: 0, errors: 0 };
  const byPatch = new Map();
  let stop = null;
  let fatal = null;
  const budgetMs = deadlineMs - startMs;
  const stopReason = () => {
    if (now() >= deadlineMs) return 'time budget used';
    if (stored0 + c.stored >= dailyCap) return 'daily cap reached';
    if (client.stats(region).wait429Ms > budgetMs / 2) return 'too much time lost to 429s';
    if (c.errors >= MAX_ERRORS) return 'too many errors';
    return null;
  };

  try {
    const age = state.seedsAt ? t0 - Date.parse(state.seedsAt) / 1000 : Infinity;
    if (age > SEEDS_MAX_AGE_S || !state.seeds.length) {
      try {
        state = await refreshSeeds(client, region, state, t0, log);
      } catch (e) {
        if (e.fatal || !state.seeds.length) throw e;
        log(`${region}: ladder refresh failed (${e.message}), keeping the old seeds`);
      }
    }
    const n = state.seeds.length;
    if (!n) stop = 'no seeds';
    for (let done = 0; !stop && done < n; done++) {
      if ((stop = stopReason())) break;
      const seed = state.seeds[state.cursor % n];
      const startedS = nowS();
      const since = Math.max(state.checked[seed.puuid] || 0, startedS - lookbackDays * 86400);
      let ids;
      try {
        ids = await client.matchIds(region, seed.puuid, { startTime: since, count: 20 });
      } catch (e) {
        if (e.fatal) throw e;
        c.errors++;
        log(`${region}: ${e.message}`);
        state.cursor = (state.cursor + 1) % n;
        continue;
      }
      c.ids += ids.length;
      let complete = true;
      let retry = false;
      for (const id of ids) {
        if (seen.has(id)) continue;
        if ((stop = stopReason())) {
          complete = false;
          break;
        }
        let m;
        try {
          m = await client.match(region, id);
        } catch (e) {
          if (e.fatal) throw e;
          c.errors++;
          log(`${region}: ${e.message}`);
          retry = true;
          continue;
        }
        c.fetched++;
        if (!m?.info) {
          seen.set(id, nowS());
          continue;
        }
        seen.set(id, Math.floor((m.info.game_datetime || now()) / 1000));
        if (m.info.queue_id !== RANKED_QUEUE) {
          c.skipped++;
          continue;
        }
        const gameS = Math.floor((m.info.game_datetime || now()) / 1000);
        const patch = patchOfGameVersion(m.info.game_version) || patchAt(patches, gameS) || 'unknown';
        if (!byPatch.has(patch)) byPatch.set(patch, []);
        byPatch.get(patch).push(JSON.stringify({ region, foundVia: seed.tier, fetchedAt: new Date(now()).toISOString(), ddPatch, match: m }));
        c.stored++;
      }
      if (!complete) break;
      state.cursor = (state.cursor + 1) % n;
      if (!retry) {
        state.checked[seed.puuid] = startedS;
        c.checked++;
      }
    }
    stop ||= 'all seeds checked';
  } catch (e) {
    if (!(e instanceof RiotError) || !e.fatal) {
      // Keep what was collected, then let the run fail.
      stop = 'error';
      fatal = e;
    } else {
      stop = 'key rejected';
      fatal = e;
    }
  } finally {
    for (const [patch, lines] of byPatch) {
      writeFile(path.join(store, 'raw', patch, region, `${stamp(startMs)}.ndjson.gz`), zlib.gzipSync(lines.join('\n') + '\n'));
    }
    writeFile(stateFile, JSON.stringify(state));
    writeFile(seenFile, [...seen].map(([id, t]) => `${id}\t${t}`).join('\n') + (seen.size ? '\n' : ''));
    writeFile(dailyFile, JSON.stringify({ date: today, count: stored0 + c.stored }));
  }

  const s = client.stats(region);
  const line = `${region}: seeds ${state.seeds.length}, players checked ${c.checked}, ids listed ${c.ids}, fetched ${c.fetched}, stored ${c.stored}, skipped non-ranked ${c.skipped}, errors ${c.errors}, 429 waits ${Math.round(s.wait429Ms / 1000)}s, stopped: ${stop}`;
  log(line);
  return { region, stored: c.stored, line, fatal };
}

/**
 * Runs every region at once. Writes what each region did even when one fails, then throws the
 * first fatal error (a rejected key, or a bug) so the job turns red.
 */
export async function ingest({ client, store, regions = Object.keys(REGIONS), minutes = 12, dailyCap = 1500, lookbackDays = 3, now = () => Date.now(), log = console.log, ddPatch = null }) {
  const startMs = now();
  const deadlineMs = startMs + minutes * 60_000;
  const patches = notePatch(store, ddPatch, Math.floor(startMs / 1000));
  const results = await Promise.all(regions.map((region) => runRegion({ client, region, store, startMs, deadlineMs, dailyCap, lookbackDays, now, log, ddPatch, patches })));
  const total = results.reduce((n, r) => n + r.stored, 0);
  const summary = `${total} new ranked matches (${results.map((r) => `${r.region} ${r.stored}`).join(', ')})`;
  const fatal = results.find((r) => r.fatal)?.fatal;
  if (fatal) throw fatal;
  return { total, summary, results };
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Bad arguments near "${argv[i]}"`);
    o[argv[i].slice(2)] = argv[i + 1];
  }
  return o;
}

async function main() {
  const a = args(process.argv.slice(2));
  if (!a.store) throw new Error('--store <dir> is required');
  if (!process.env.RIOT_API_KEY) throw new Error('RIOT_API_KEY is not set');
  const log = (m) => console.log(m);
  const client = createClient({ key: process.env.RIOT_API_KEY, share: a.share ? Number(a.share) : 0.6, log });
  const regions = a.regions ? a.regions.split(',').map((r) => r.trim().toLowerCase()) : Object.keys(REGIONS);
  const out = process.env.GITHUB_OUTPUT;
  let result;
  try {
    // Data Dragon's patch dates the games (see the header). Without it the run still collects,
    // filing games under the patches already recorded.
    const ddPatch = await dataDragon().then((d) => patchOf(d.version), () => null);
    if (!ddPatch) log('Data Dragon did not answer: games are filed under the patches already recorded');
    result = await ingest({
      ddPatch,
      client,
      store: a.store,
      regions,
      minutes: a.minutes ? Number(a.minutes) : 12,
      dailyCap: a['daily-cap'] ? Number(a['daily-cap']) : 1500,
      lookbackDays: a['lookback-days'] ? Number(a['lookback-days']) : 3,
      log,
    });
  } catch (e) {
    console.error(e instanceof RiotError ? e.message : `Ingest failed: ${e?.name || 'Error'}`);
    process.exitCode = 1;
    return;
  }
  console.log(result.summary);
  if (out) fs.appendFileSync(out, `new=${result.total}\nsummary=${result.summary}\n`);
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(new URL(import.meta.url)) === fs.realpathSync(process.argv[1])) await main();
