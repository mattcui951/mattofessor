// Riot's TFT API: the three ladders (challenger, grandmaster, master), a player's recent match ids
// and a match, for the regions we collect (KR, EUW1, NA1).
//
// The key is a Personal key that the owner's own lookups share, so this client is polite: it keeps
// every rate-limit window under a share of the limit (60% by default), counts what Riot says the
// key has used (the other apps' requests too) and waits out a 429 as told. Limits are per key and
// per host, so each host has its own limiter and the three regions never wait on one another.
//
// Nothing here puts a player id into a message: the by-puuid address is described by its endpoint
// name, never by its URL, because the Actions logs of this public repository are public.

/** Platform hosts answer the ladders, regional hosts answer the matches. */
export const REGIONS = {
  kr: { platform: 'https://kr.api.riotgames.com', regional: 'https://asia.api.riotgames.com' },
  euw1: { platform: 'https://euw1.api.riotgames.com', regional: 'https://europe.api.riotgames.com' },
  na1: { platform: 'https://na1.api.riotgames.com', regional: 'https://americas.api.riotgames.com' },
};

/** Until a response tells us the key's limits (a Personal key's usual ones). */
export const DEFAULT_LIMITS = '20:1,100:120';

const BACKOFF_MS = 1000;
const RETRY_AFTER_DEFAULT_S = 10;
const MAX_429_RETRIES = 5;
const MAX_TRIES = 4;
const TIMEOUT_MS = 30_000;

export class RiotError extends Error {
  /** `fatal`: the key was rejected, so nothing else can work. */
  constructor(message, { status = 0, fatal = false } = {}) {
    super(message);
    this.name = 'RiotError';
    this.status = status;
    this.fatal = fatal;
  }
}

/** `"20:1,100:120"` to `[{ limit: 20, seconds: 1 }, { limit: 100, seconds: 120 }]`. */
export function parseLimits(header) {
  const out = [];
  for (const part of String(header ?? '').split(',')) {
    const [limit, seconds] = part.trim().split(':').map(Number);
    if (limit > 0 && seconds > 0) out.push({ limit, seconds });
  }
  return out;
}

/** `"3:1,40:120"` to `[{ count: 3, seconds: 1 }, { count: 40, seconds: 120 }]`. */
export function parseCounts(header) {
  const out = [];
  for (const part of String(header ?? '').split(',')) {
    const [count, seconds] = part.trim().split(':').map(Number);
    if (count >= 0 && seconds > 0 && part.includes(':')) out.push({ count, seconds });
  }
  return out;
}

/** `Linux Version 16.24.734.1234 (...) [PUBLIC] <Releases/16.24>` to `16.24`; null when absent. */
export function patchOfGameVersion(v) {
  const s = String(v ?? '');
  return /Version[^\d]*(\d+\.\d+)\./.exec(s)?.[1] ?? /Releases\/(\d+\.\d+)/.exec(s)?.[1] ?? null;
}

/**
 * Waits so that, in every known window, our requests plus what other apps used stay under
 * `share` of the limit. Own requests are timestamped here; the other apps' use is whatever
 * Riot's count says beyond ours, assumed to last until that window would have ended.
 */
class Bucket {
  constructor(limits, share, now, sleep) {
    this.windows = limits;
    this.share = share;
    this.now = now;
    this.sleep = sleep;
    this.stamps = [];
    this.others = new Map(); // window seconds -> { n, at }
  }

  setLimits(limits) {
    if (limits.length) this.windows = limits;
  }

  /** Milliseconds to wait before the next request, 0 when it can go now. */
  delay() {
    const t = this.now();
    let wait = 0;
    for (const w of this.windows) {
      const span = w.seconds * 1000;
      const allowed = Math.max(1, Math.floor(this.share * w.limit));
      const own = this.stamps.filter((s) => t - s < span);
      const o = this.others.get(w.seconds);
      const oActive = o && t - o.at < span;
      const used = own.length + (oActive ? o.n : 0);
      if (used < allowed) continue;
      const need = used - allowed + 1;
      const release = own.length >= need ? own[need - 1] + span : oActive ? o.at + span : t;
      wait = Math.max(wait, release - t);
    }
    return wait;
  }

  async acquire() {
    for (let wait = this.delay(); wait > 0; wait = this.delay()) await this.sleep(wait + 5);
    const t = this.now();
    const longest = Math.max(1, ...this.windows.map((w) => w.seconds)) * 1000;
    this.stamps = this.stamps.filter((s) => t - s < longest);
    this.stamps.push(t);
  }

  /** Riot's own count for each window, after a response. */
  observe(counts) {
    const t = this.now();
    for (const c of counts) {
      const mine = this.stamps.filter((s) => t - s < c.seconds * 1000).length;
      this.others.set(c.seconds, { n: Math.max(0, c.count - mine), at: t });
    }
  }
}

/**
 * `fetch`, `now` (ms) and `sleep` (ms) are injected so tests run without a network or a clock.
 * `share` is the part of each limit we may use. `log` receives plain progress lines (no player data).
 */
export function createClient({
  key,
  fetch = globalThis.fetch,
  share = 0.6,
  now = () => Date.now(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = () => {},
} = {}) {
  const hosts = new Map(); // base -> { app: Bucket, methods: Map<name, Bucket>, chain, requests, wait429Ms }
  const host = (base) => {
    if (!hosts.has(base)) {
      hosts.set(base, { app: new Bucket(parseLimits(DEFAULT_LIMITS), share, now, sleep), methods: new Map(), chain: Promise.resolve(), requests: 0, wait429Ms: 0 });
    }
    return hosts.get(base);
  };

  // One caller at a time per host passes the limiter, so concurrent calls cannot all slip in at once.
  const acquire = (h, endpoint) => {
    const run = async () => {
      await h.app.acquire();
      const m = h.methods.get(endpoint);
      if (m) await m.acquire();
    };
    const next = h.chain.then(run, run);
    h.chain = next.catch(() => {});
    return next;
  };

  const learn = (h, endpoint, headers) => {
    h.app.setLimits(parseLimits(headers.get('x-app-rate-limit')));
    h.app.observe(parseCounts(headers.get('x-app-rate-limit-count')));
    const ml = parseLimits(headers.get('x-method-rate-limit'));
    if (ml.length) {
      if (!h.methods.has(endpoint)) h.methods.set(endpoint, new Bucket(ml, share, now, sleep));
      const m = h.methods.get(endpoint);
      m.setLimits(ml);
      m.observe(parseCounts(headers.get('x-method-rate-limit-count')));
    }
  };

  /** `endpoint` names the call in messages and limits; the URL itself never appears in an error. */
  async function request(base, region, endpoint, path, { allow404 = false } = {}) {
    const h = host(base);
    const where = `Riot ${endpoint} (${region})`;
    let tries = 0;
    let retries429 = 0;
    for (;;) {
      await acquire(h, endpoint);
      h.requests++;
      let res;
      try {
        // A secret pasted with a stray space or line break still works.
        res = await fetch(base + path, { headers: { 'X-Riot-Token': String(key).trim() }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch {
        if (++tries < MAX_TRIES) {
          await sleep(BACKOFF_MS * 2 ** (tries - 1));
          continue;
        }
        throw new RiotError(`${where}: no answer (network error or timeout) after ${MAX_TRIES} tries`);
      }
      learn(h, endpoint, res.headers);
      if (res.ok) {
        try {
          return await res.json();
        } catch {
          throw new RiotError(`${where}: the answer was not JSON`, { status: res.status });
        }
      }
      if (res.status === 401 || res.status === 403) {
        throw new RiotError(`RIOT_API_KEY was rejected (HTTP ${res.status}). Renew the Personal key and update the repository secret.`, { status: res.status, fatal: true });
      }
      if (res.status === 404 && allow404) return null;
      if (res.status === 429) {
        if (++retries429 > MAX_429_RETRIES) {
          throw new RiotError(`${where}: still rate limited (HTTP 429, ${res.headers.get('x-rate-limit-type') || 'service'}) after ${MAX_429_RETRIES} waits`, { status: 429 });
        }
        const s = Number(res.headers.get('retry-after'));
        const ms = (Number.isFinite(s) && s > 0 ? s : RETRY_AFTER_DEFAULT_S) * 1000;
        log(`${where}: rate limited (${res.headers.get('x-rate-limit-type') || 'service'}), waiting ${ms / 1000}s`);
        h.wait429Ms += ms;
        await sleep(ms);
        continue;
      }
      if (res.status >= 500 && ++tries < MAX_TRIES) {
        await sleep(BACKOFF_MS * 2 ** (tries - 1));
        continue;
      }
      throw new RiotError(`${where}: HTTP ${res.status}`, { status: res.status });
    }
  }

  const known = (region) => {
    const r = REGIONS[region];
    if (!r) throw new RiotError(`Unknown region "${region}"`);
    return r;
  };

  return {
    /** The league's players: `[{ puuid, tier }]`, tier lower case (`challenger`). */
    async ladder(region, tier) {
      const r = known(region);
      const body = await request(r.platform, region, `ladder ${tier}`, `/tft/league/v1/${tier}`);
      const t = String(body?.tier || tier).toLowerCase();
      return (body?.entries || []).filter((e) => e?.puuid).map((e) => ({ puuid: e.puuid, tier: t }));
    },
    /** Ids of a player's matches since `startTime` (epoch seconds), newest first. */
    async matchIds(region, puuid, { startTime, count = 20 } = {}) {
      const r = known(region);
      const q = new URLSearchParams({ start: '0', count: String(count) });
      if (startTime) q.set('startTime', String(Math.floor(startTime)));
      const ids = await request(r.regional, region, 'match ids', `/tft/match/v1/matches/by-puuid/${encodeURIComponent(puuid)}/ids?${q}`);
      return Array.isArray(ids) ? ids : [];
    },
    /** The match, or null when Riot no longer has it. */
    async match(region, id) {
      const r = known(region);
      return request(r.regional, region, 'match', `/tft/match/v1/matches/${encodeURIComponent(id)}`, { allow404: true });
    },
    /** Requests sent and milliseconds spent waiting out 429s, for a region's two hosts. */
    stats(region) {
      const r = known(region);
      const hs = [r.platform, r.regional].map((b) => hosts.get(b)).filter(Boolean);
      return { requests: hs.reduce((n, h) => n + h.requests, 0), wait429Ms: hs.reduce((n, h) => n + h.wait429Ms, 0) };
    },
  };
}
