// The Riot client and the hourly ingest, with a fake fetch and a fake clock: no network, no waiting.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createClient, parseLimits, parseCounts, patchOfGameVersion, RiotError } from './riot.mjs';
import { ingest, notePatch, patchAt, SEEN_KEEP_S } from './riot-ingest.mjs';

const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
const VERSION = 'Linux Version 16.24.734.1234 (Dec 01 2026/12:00:00) [PUBLIC] <Releases/16.24>';

/** A clock whose sleep moves time forward instead of waiting. */
function clock(start = T0) {
  const c = { t: start, slept: [] };
  c.now = () => c.t;
  c.sleep = async (ms) => {
    c.slept.push(ms);
    c.t += ms;
  };
  return c;
}
const reply = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tft-riot-'));
const readRaw = (file) => zlib.gunzipSync(fs.readFileSync(file)).toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).sort() : []);

test('rate limit headers parse into windows and counts', () => {
  assert.deepEqual(parseLimits('20:1,100:120'), [{ limit: 20, seconds: 1 }, { limit: 100, seconds: 120 }]);
  assert.deepEqual(parseCounts('3:1,40:120'), [{ count: 3, seconds: 1 }, { count: 40, seconds: 120 }]);
  assert.deepEqual(parseLimits(null), []);
  assert.deepEqual(parseLimits('junk,5:0'), []);
});

test('patch comes from the game version string', () => {
  assert.equal(patchOfGameVersion(VERSION), '16.24');
  assert.equal(patchOfGameVersion('Linux Version 16.3.512.99 (Feb 02 2026/09:00:00) [PUBLIC]'), '16.3');
  assert.equal(patchOfGameVersion('Version 17.1.1.1'), '17.1');
  assert.equal(patchOfGameVersion('nothing here'), null);
  assert.equal(patchOfGameVersion(undefined), null);
});

test('requests stay under the share of every window', async () => {
  const c = clock();
  const times = [];
  const fetch = async () => {
    times.push(c.t);
    return reply([], 200, { 'x-app-rate-limit': '10:1,50:10', 'x-app-rate-limit-count': `${times.length}:1,${times.length}:10` });
  };
  const client = createClient({ key: 'k', fetch, share: 0.5, now: c.now, sleep: c.sleep });
  for (let i = 0; i < 40; i++) await client.matchIds('kr', 'p', { startTime: 1 });
  for (const [span, allowed] of [[1000, 5], [10_000, 25]]) {
    for (const a of times) assert.ok(times.filter((t) => t >= a && t < a + span).length <= allowed, `window ${span}`);
  }
  assert.ok(c.t - T0 >= 10_000, 'the 40 requests had to be spread out');
});

test('requests other apps made with the same key slow us down', async () => {
  const c = clock();
  const times = [];
  const counts = ['5:1', '9:1']; // Riot counts more than we sent: the owner's app is busy
  const fetch = async () => {
    times.push(c.t);
    return reply([], 200, { 'x-app-rate-limit': '10:1', 'x-app-rate-limit-count': counts[times.length - 1] ?? '1:1' });
  };
  const client = createClient({ key: 'k', fetch, share: 0.6, now: c.now, sleep: c.sleep });
  for (let i = 0; i < 3; i++) await client.matchIds('kr', 'p', {});
  assert.ok(times[2] - times[0] >= 1000, 'third request waits for the window');
});

test('a 429 waits Retry-After and retries, and counts the wait', async () => {
  const c = clock();
  let n = 0;
  const fetch = async () => (++n === 1 ? reply({}, 429, { 'retry-after': '7', 'x-rate-limit-type': 'application' }) : reply({ info: {} }));
  const logs = [];
  const client = createClient({ key: 'k', fetch, now: c.now, sleep: c.sleep, log: (m) => logs.push(m) });
  assert.deepEqual(await client.match('kr', 'KR_1'), { info: {} });
  assert.equal(n, 2);
  assert.ok(c.slept.includes(7000));
  assert.equal(client.stats('kr').wait429Ms, 7000);
  assert.equal(logs.length, 1);
});

test('a 429 without Retry-After waits 10 seconds; endless 429s give up', async () => {
  const c = clock();
  const client = createClient({ key: 'k', fetch: async () => reply({}, 429), now: c.now, sleep: c.sleep });
  await assert.rejects(client.match('kr', 'KR_1'), (e) => e instanceof RiotError && e.status === 429);
  assert.equal(client.stats('kr').wait429Ms, 5 * 10_000);
});

test('a rejected key is a clear fatal error without the player id in it', async () => {
  const c = clock();
  const puuid = 'PUUID-abc-123-secret';
  const client = createClient({ key: 'KEY-SECRET', fetch: async () => reply({}, 403), now: c.now, sleep: c.sleep });
  await assert.rejects(client.matchIds('euw1', puuid, { startTime: 1 }), (e) => {
    assert.ok(e instanceof RiotError && e.fatal && e.status === 403);
    assert.match(e.message, /RIOT_API_KEY was rejected \(HTTP 403\)/);
    assert.ok(!e.message.includes(puuid) && !e.message.includes('KEY-SECRET'));
    return true;
  });
});

test('5xx and network errors back off and retry, up to 4 tries; 404 on a match is null', async () => {
  const c = clock();
  let n = 0;
  const flaky = createClient({ key: 'k', fetch: async () => (++n < 4 ? (n === 2 ? Promise.reject(new Error('socket PUUID-x')) : reply({}, 502)) : reply(['KR_1'])), now: c.now, sleep: c.sleep });
  assert.deepEqual(await flaky.matchIds('kr', 'p', {}), ['KR_1']);
  assert.deepEqual(c.slept.slice(0, 3), [1000, 2000, 4000]);

  n = 0;
  const down = createClient({ key: 'k', fetch: async () => (++n, reply({}, 500)), now: c.now, sleep: c.sleep });
  await assert.rejects(down.matchIds('kr', 'PUUID-zzz', {}), (e) => e.status === 500 && !e.message.includes('PUUID-zzz'));
  assert.equal(n, 4);

  const gone = createClient({ key: 'k', fetch: async () => reply({}, 404), now: c.now, sleep: c.sleep });
  assert.equal(await gone.match('na1', 'NA1_5'), null);
});

test('hosts follow the region: ladders on the platform, matches on the regional host', async () => {
  const c = clock();
  const urls = [];
  const fetch = async (url, init) => {
    urls.push(String(url));
    assert.equal(init.headers['X-Riot-Token'], 'k');
    return reply(url.includes('/league/') ? { tier: 'CHALLENGER', entries: [{ puuid: 'a', leaguePoints: 1 }, { leaguePoints: 2 }] } : []);
  };
  const client = createClient({ key: 'k', fetch, now: c.now, sleep: c.sleep });
  assert.deepEqual(await client.ladder('kr', 'challenger'), [{ puuid: 'a', tier: 'challenger' }]);
  await client.matchIds('kr', 'a', { startTime: 123, count: 20 });
  await client.match('euw1', 'EUW1_1');
  assert.equal(urls[0], 'https://kr.api.riotgames.com/tft/league/v1/challenger');
  assert.equal(urls[1], 'https://asia.api.riotgames.com/tft/match/v1/matches/by-puuid/a/ids?start=0&count=20&startTime=123');
  assert.equal(urls[2], 'https://europe.api.riotgames.com/tft/match/v1/matches/EUW1_1');
});

// ---- ingest, driven by a fake client ----

test('TFT CLI entry points run through a linked workspace without a Riot key', (t) => {
  const root = tmp();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const link = path.join(root, 'tft');
  const store = path.join(root, 'store');
  fs.symlinkSync(fileURLToPath(new URL('.', import.meta.url)), link, 'junction');
  for (const [file, args, error] of [
    ['riot-ingest.mjs', ['--store', store], /RIOT_API_KEY is not set/],
    ['riot-build.mjs', [], /usage: node riot-build\.mjs/],
    ['build.mjs', [], /usage: node build\.mjs/],
    ['ref.mjs', [], /usage: node ref\.mjs/],
    ['fixtures/riot/scrub.mjs', [], /usage: node fixtures\/riot\/scrub\.mjs/],
  ]) {
    const result = spawnSync(process.execPath, [path.join(link, file), ...args], { encoding: 'utf8', env: { RIOT_API_KEY: '' } });
    assert.equal(result.status, 1, file);
    assert.match(result.stderr, error);
  }
  assert.equal(fs.existsSync(store), false);
});

const payload = (id, { queue = 1100, version = VERSION, dt = T0 } = {}) => ({
  metadata: { match_id: id, participants: ['x'] },
  info: { game_datetime: dt, game_version: version, queue_id: queue, tft_set_number: 16, participants: [{ placement: 1, riotIdGameName: 'n' }] },
});

/** `data[region] = { ladders: { challenger: [puuid], ... }, ids: { puuid: [matchId] }, matches: { id: payload } }` */
function fakeClient(data, { onMatch, fail } = {}) {
  const calls = { ladder: 0, matchIds: 0, match: [] };
  return {
    calls,
    async ladder(region, tier) {
      calls.ladder++;
      return (data[region].ladders[tier] || []).map((puuid) => ({ puuid, tier }));
    },
    async matchIds(region, puuid) {
      calls.matchIds++;
      if (fail) throw fail;
      return data[region].ids[puuid] || [];
    },
    async match(region, id) {
      calls.match.push(id);
      onMatch?.(id);
      return data[region].matches[id] ?? null;
    },
    stats: () => ({ requests: 0, wait429Ms: 0 }),
  };
}

const krWorld = () => ({
  kr: {
    ladders: { challenger: ['P1'], grandmaster: [], master: ['P2'] },
    ids: { P1: ['KR_1', 'KR_2'], P2: ['KR_1', 'KR_3'] },
    matches: { KR_1: payload('KR_1'), KR_2: payload('KR_2', { queue: 1160 }), KR_3: payload('KR_3', { version: 'Linux Version 16.23.1.1 [PUBLIC]' }) },
  },
});
const run = (client, store, c, extra = {}) => ingest({ client, store, regions: ['kr'], now: c.now, log: () => {}, ...extra });

test('ingest stores new ranked matches once, skips other queues, and writes the layout', async () => {
  const store = tmp();
  const c = clock();
  const client = fakeClient(krWorld());
  const r = await run(client, store, c);
  assert.equal(r.total, 2);
  assert.deepEqual(client.calls.match, ['KR_1', 'KR_2', 'KR_3'], 'KR_1 is listed twice but fetched once');

  const seen = fs.readFileSync(path.join(store, 'seen', 'kr.txt'), 'utf8').trim().split('\n');
  assert.deepEqual(seen.map((l) => l.split('\t')[0]), ['KR_1', 'KR_2', 'KR_3'], 'the skipped match is marked seen too');
  assert.equal(seen[0].split('\t')[1], String(T0 / 1000));

  assert.deepEqual(files(path.join(store, 'raw')), ['16.23', '16.23/kr', '16.23/kr/20261201T120000Z.ndjson.gz', '16.24', '16.24/kr', '16.24/kr/20261201T120000Z.ndjson.gz']);
  const rows = readRaw(path.join(store, 'raw', '16.24', 'kr', '20261201T120000Z.ndjson.gz'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].region, 'kr');
  assert.equal(rows[0].foundVia, 'challenger');
  assert.match(rows[0].fetchedAt, /^2026-12-01T12:00:00/);
  assert.deepEqual(rows[0].match, krWorld().kr.matches.KR_1, 'the payload is kept whole');
  assert.equal(readRaw(path.join(store, 'raw', '16.23', 'kr', '20261201T120000Z.ndjson.gz'))[0].foundVia, 'master');

  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(store, 'daily', 'kr.json'), 'utf8')), { date: '2026-12-01', count: 2 });

  // Next hour: nothing new, so nothing is fetched and no raw file is written.
  const again = fakeClient(krWorld());
  c.t += 3600_000;
  const r2 = await run(again, store, c);
  assert.equal(r2.total, 0);
  assert.deepEqual(again.calls.match, []);
  assert.equal(files(path.join(store, 'raw')).filter((f) => f.endsWith('.gz')).length, 2);
});

test('the daily cap stops a region and carries over to the next run of the day', async () => {
  const store = tmp();
  const c = clock();
  const r = await run(fakeClient(krWorld()), store, c, { dailyCap: 1 });
  assert.equal(r.total, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(store, 'daily', 'kr.json'), 'utf8')).count, 1);
  c.t += 3600_000;
  const second = fakeClient(krWorld());
  assert.equal((await run(second, store, c, { dailyCap: 1 })).total, 0);
  assert.deepEqual(second.calls.match, []);
  // The next UTC day starts a fresh count.
  c.t += 24 * 3600_000;
  assert.ok((await run(fakeClient(krWorld()), store, c, { dailyCap: 1 })).total >= 1);
});

test('a failed match fetch leaves that player eligible to recover the match on the next run', async (t) => {
  const store = tmp();
  t.after(() => fs.rmSync(store, { recursive: true, force: true }));
  const c = clock();
  const dt = T0 - 60_000;
  const client = fakeClient({ kr: { ladders: { challenger: ['P1'] }, ids: {}, matches: { KR_1: payload('KR_1', { dt }) } } }, {
    onMatch: () => { if (c.t === T0) throw new RiotError('Riot match (kr): HTTP 500', { status: 500 }); },
  });
  client.matchIds = async (_region, _puuid, { startTime }) => startTime <= dt / 1000 ? ['KR_1'] : [];
  assert.equal((await run(client, store, c)).total, 0);
  c.t += 3600_000;
  assert.equal((await run(client, store, c)).total, 1);
  assert.deepEqual(client.calls.match, ['KR_1', 'KR_1']);
});

test('the time budget stops the run, and the cursor carries on in the next one', async () => {
  const store = tmp();
  const c = clock();
  const world = {
    kr: {
      ladders: { challenger: ['P1', 'P2', 'P3'], grandmaster: [], master: [] },
      ids: { P1: ['KR_1'], P2: ['KR_2'], P3: ['KR_3'] },
      matches: { KR_1: payload('KR_1'), KR_2: payload('KR_2'), KR_3: payload('KR_3') },
    },
  };
  const slow = () => fakeClient(world, { onMatch: () => (c.t += 40_000) });
  const first = slow();
  await run(first, store, c, { minutes: 1 });
  assert.deepEqual(first.calls.match, ['KR_1', 'KR_2'], 'each match costs 40 s of a 60 s budget');
  let state = JSON.parse(fs.readFileSync(path.join(store, 'state', 'kr.json'), 'utf8'));
  assert.equal(state.cursor, 2);
  assert.deepEqual(Object.keys(state.checked), ['P1', 'P2']);

  c.t += 3600_000;
  const second = slow();
  await run(second, store, c, { minutes: 1 });
  assert.deepEqual(second.calls.match, ['KR_3']);
  state = JSON.parse(fs.readFileSync(path.join(store, 'state', 'kr.json'), 'utf8'));
  assert.equal(Object.keys(state.checked).length, 3);
  assert.equal(state.cursor, 2, 'it wrapped past the end and went round once');
});

test('seeds refresh after 24 hours and drop players that left the ladder', async () => {
  const store = tmp();
  const c = clock();
  const world = krWorld();
  const client = fakeClient(world);
  await run(client, store, c);
  assert.equal(client.calls.ladder, 3);
  c.t += 23 * 3600_000;
  await run(client, store, c);
  assert.equal(client.calls.ladder, 3, 'still fresh');
  world.kr.ladders.master = [];
  c.t += 2 * 3600_000;
  await run(client, store, c);
  assert.equal(client.calls.ladder, 6);
  const state = JSON.parse(fs.readFileSync(path.join(store, 'state', 'kr.json'), 'utf8'));
  assert.deepEqual(state.seeds.map((s) => s.puuid), ['P1']);
  assert.deepEqual(Object.keys(state.checked), ['P1']);
});

test('seen lines older than 35 days are pruned', async () => {
  const store = tmp();
  const c = clock();
  const nowS = T0 / 1000;
  fs.mkdirSync(path.join(store, 'seen'), { recursive: true });
  fs.writeFileSync(path.join(store, 'seen', 'kr.txt'), `KR_OLD\t${nowS - SEEN_KEEP_S - 10}\nKR_NEW\t${nowS - 86400}\n`);
  await run(fakeClient({ kr: { ladders: { challenger: [], grandmaster: [], master: [] }, ids: {}, matches: {} } }), store, c);
  const ids = fs.readFileSync(path.join(store, 'seen', 'kr.txt'), 'utf8').trim().split('\n').map((l) => l.split('\t')[0]);
  assert.deepEqual(ids, ['KR_NEW']);
});

test('a rejected key still writes what was done, then fails the run', async () => {
  const store = tmp();
  const c = clock();
  const fatal = new RiotError('RIOT_API_KEY was rejected (HTTP 403)', { status: 403, fatal: true });
  await assert.rejects(run(fakeClient(krWorld(), { fail: fatal }), store, c), /rejected/);
  assert.ok(fs.existsSync(path.join(store, 'state', 'kr.json')));
  assert.ok(fs.existsSync(path.join(store, 'daily', 'kr.json')));
});

test('regions run side by side and each keeps its own files', async () => {
  const store = tmp();
  const c = clock();
  const world = { kr: krWorld().kr, na1: { ladders: { challenger: ['Q1'], grandmaster: [], master: [] }, ids: { Q1: ['NA1_9'] }, matches: { NA1_9: payload('NA1_9') } } };
  const r = await ingest({ client: fakeClient(world), store, regions: ['kr', 'na1'], now: c.now, log: () => {} });
  assert.equal(r.total, 3);
  assert.match(r.summary, /3 new ranked matches \(kr 2, na1 1\)/);
  assert.ok(fs.existsSync(path.join(store, 'raw', '16.24', 'na1')));
});

test('logs and errors never carry player ids, names or the key', async () => {
  const store = tmp();
  const c = clock();
  const PUUIDS = ['PUUID-AAAA-1111-secret', 'PUUID-BBBB-2222-secret', 'PUUID-CCCC-3333-secret'];
  const NAMES = ['SecretGameName', 'SecretTagLine'];
  const KEY = 'RGAPI-fake-key-0000';
  const secrets = [...PUUIDS, ...NAMES, KEY];
  const m = payload('KR_1');
  m.info.participants = [{ puuid: PUUIDS[0], riotIdGameName: NAMES[0], riotIdTagline: NAMES[1], placement: 1 }];
  const mode = { p3: 500, p2: 429 };
  const fetch = async (url) => {
    const u = String(url);
    if (u.includes('/league/v1/')) return reply(u.endsWith('/challenger') ? { tier: 'CHALLENGER', entries: PUUIDS.map((puuid) => ({ puuid })) } : { tier: 'X', entries: [] });
    if (u.includes(PUUIDS[2])) return reply({}, mode.p3);
    if (u.includes(PUUIDS[1]) && mode.p2) {
      const s = mode.p2;
      mode.p2 = 0;
      return reply({}, s, { 'retry-after': '2' });
    }
    if (u.includes('/by-puuid/')) return reply(['KR_1']);
    return reply(m);
  };
  const logs = [];
  const log = (x) => logs.push(String(x));
  const client = createClient({ key: KEY, fetch, now: c.now, sleep: c.sleep, log });
  await ingest({ client, store, regions: ['kr'], now: c.now, log });
  assert.ok(logs.length >= 3, 'the run did log');
  assert.ok(logs.some((l) => l.includes('HTTP 500')), 'the 5xx error was logged');
  for (const l of logs) for (const s of secrets) assert.ok(!l.includes(s), `log leaks ${s}: ${l}`);

  // The same with a rejected key: the thrown error is clean too.
  const store2 = tmp();
  const logs2 = [];
  const log2 = (x) => logs2.push(String(x));
  const denied = createClient({ key: KEY, fetch: async (u) => (String(u).includes('/league/') ? reply({ tier: 'C', entries: [{ puuid: PUUIDS[0] }] }) : reply({}, 401)), now: c.now, sleep: c.sleep, log: log2 });
  await assert.rejects(ingest({ client: denied, store: store2, regions: ['kr'], now: c.now, log: log2 }), (e) => {
    for (const s of secrets) assert.ok(!e.message.includes(s) && !String(e.stack).includes(s), `error leaks ${s}`);
    return true;
  });
  for (const l of logs2) for (const s of secrets) assert.ok(!l.includes(s), `log leaks ${s}`);
});

test('patches: Set 19 game_version carries none, so games are dated by Data Dragon patch boundaries', () => {
  assert.equal(patchOfGameVersion('TFT Unreal Version ?.?.?.?'), null);
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'tft-patches-'));
  assert.deepEqual(notePatch(store, '16.24', 1000), [{ patch: '16.24', since: 0 }]);
  assert.deepEqual(notePatch(store, '16.24', 2000), [{ patch: '16.24', since: 0 }]);
  const list = notePatch(store, '17.1', 5000);
  assert.deepEqual(list, [{ patch: '16.24', since: 0 }, { patch: '17.1', since: 5000 }]);
  assert.deepEqual(notePatch(store, null, 6000), list);
  assert.equal(patchAt(list, 4999), '16.24');
  assert.equal(patchAt(list, 5000), '17.1');
  assert.equal(patchAt([], 5000), null);
});
