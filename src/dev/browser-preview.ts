// Dev-only: lets the UI run in a plain browser tab for visual checks, against the running
// debug app's JSON bridge (src-tauri/src/dev.rs). Open http://localhost:1431/ (main window),
// /#overlay, /#spells, /#cards, /#gold or /#tftcard (with ?standalone: a sample pinned comp). Writes are no-ops except the few the bridge allows.
//
// TFT region picker (Riot regions): the standalone copy is the admin's (Settings > Admin on), so the picker offers
// KR, EUW, NA and KR+EUW+NA besides CN, with sample Riot data built from the CN samples (master bracket only, no
// augments, positions, transitions or history). ?noadmin is a player's copy: no picker, CN only. ?noadmin&tftriotflag is a
// player's copy with the index's `flags.riotRegions` on: only the Riot regions with >= 2000 master boards and a comp
// are offered (the sample NA has 1,999 boards, so it is left out). ?tftnoriot drops the Riot sources from the index.
// ?tftnoref drops the reference texts from the index (names only, the old tooltips), ?tftrefoff sets the index's ref kill switch. ?tftrefreal reads the reference texts (`<patch>/ref/<lang>.json`) from the published `tft` branch. ?tftriotreal uses the published index and files together, including regional sample sizes.
import { emit } from '@tauri-apps/api/event';
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import sample from './tft-sample.json';
import statsSample from './tft-stats-sample.json';
import setSample from './tft-set-sample.json';
import historySample from './tft-history-sample.json';
import refSample from './tft-ref-sample.json';
import { en } from '../lib/locales/en';
import { pinFromComp } from '../lib/tft-pin';

const BRIDGE = 'http://127.0.0.1:17431';

async function call(path: string, args: Record<string, unknown> = {}) {
  const q = new URLSearchParams(Object.entries(args).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, String(v)]));
  const r = await fetch(`${BRIDGE}/${path}?${q}`);
  const body = await r.json();
  if (!r.ok) throw body.error ?? 'bridge error';
  return body;
}

/** The Riot regions of the sample index: [boards, matches]. NA is just under the 2,000-board floor of the flag rule. */
const RIOT_SAMPLE: Record<string, [number, number]> = { kr: [2590, 324], euw: [2576, 322], na: [1999, 311], riot: [7165, 957] };
const RIOT_LABEL: Record<string, string> = { kr: 'KR', euw: 'EUW', na: 'NA', riot: 'KR+EUW+NA' };
const BASIS = 'found through Master+ ladder players at collection time';

/** A Riot tier file made from the CN sample: the first ranked comps with exact boards, no augments, positions or transitions. */
function riotTierSample(region: string, patch: string, fetchedAt: string) {
  const [boards] = RIOT_SAMPLE[region];
  const scale = boards / sample.header.boards;
  const comps = (sample.comps as any[])
    .filter((c) => c.ranked)
    .slice(0, 4)
    .map((c) => {
      const { positions: _p, transitions: _t, ...rest } = c;
      const n = Math.max(160, Math.round(c.boards * scale * 12));
      return { ...rest, tier: 'master', boards: n, playRate: n / boards, augments: [], ranked: true };
    });
  return {
    ...sample.header,
    source: 'riot',
    region: RIOT_LABEL[region],
    patch,
    ddVersion: patch === '16.23' ? '16.23.1' : sample.header.ddVersion,
    statDate: '2026-12-13',
    fetchedAt,
    tier: 'master',
    bracketBasis: BASIS,
    boards,
    boardsEstimated: false,
    covered: 0.0685,
    rankFloor: 150,
    baselinePlace: 4.5,
    comps,
  };
}

/** A Riot statistics file made from the CN sample: play rates are shares of boards, no augments. */
function riotStatsSample(region: string, patch: string, fetchedAt: string) {
  const [boards] = RIOT_SAMPLE[region];
  const units = (statsSample.units as any[]).slice(0, 40).map((u) => ({ ...u, playRate: Math.min(0.9, u.playRate * 9), boards: Math.round(Math.min(0.9, u.playRate * 9) * boards), change: null, items: [], builds: [] }));
  const items = (statsSample.items as any[]).slice(0, 40).map((i) => ({ ...i, playRate: Math.min(0.9, i.playRate * 4), boards: Math.round(Math.min(0.9, i.playRate * 4) * boards), change: null }));
  return {
    ...statsSample,
    source: 'riot',
    region: RIOT_LABEL[region],
    patch,
    statDate: '2026-12-13',
    fetchedAt,
    tier: 'master',
    bracketBasis: BASIS,
    boards,
    boardsEstimated: false,
    estimates: { unitsPerBoard: 8.33, itemsPerBoard: 11.91 },
    rateKinds: { 'units.playRate': 'boards', 'items.playRate': 'boards', 'traits.playRate': 'boards', 'units.items.share': 'unit-boards', 'units.builds.share': 'carry-boards', 'items.holders.share': 'holdings' },
    covered: 0.0685,
    missing: ['augments'],
    units,
    items,
    traits: statsSample.traits,
    augments: [],
  };
}

/**
 * TFT mode with ?standalone, or any of the state switches below: the index and tier files come from a
 * committed sample (the top comps of a real CN file), not the debug app's bridge. Query switches try
 * the states: ?tftstale, ?tftoffline, ?tftempty, ?tftnoaug (and the Riot region ones in the header).
 */
function tftMock(cmd: string, a: Record<string, unknown>) {
  const q = new URLSearchParams(location.search);
  if (q.has('tftoffline')) throw '[offline] could not reach the TFT data feed';
  const stale = q.has('tftstale');
  const old = '2026-12-09T01:00:00.000Z';
  const index = structuredClone(sample.index) as any;
  const cur = index.patches[0];
  index.patches.push({ ...structuredClone(cur), patch: '16.23', ddVersion: '16.23.1' });
  if (q.has('tftnoaug')) index.flags = { augments: false };
  if (q.has('tftrefoff')) index.flags = { ...index.flags, ref: false };
  if (q.has('tftriotflag')) index.flags = { ...index.flags, riotRegions: true };
  // The files the pipeline lists beside the comps (statistics per bracket, set data, history).
  for (const p of index.patches) {
    p.setData = { file: `${p.patch}/set.json` };
    if (!q.has('tftnoref')) p.ref = Object.fromEntries(REF_LANGS.map((l) => [l, { file: `${p.patch}/ref/${l}.json`, missing: l === 'ko' ? 3 : 0 }]));
    for (const [t, e] of Object.entries(p.sources.cn.tiers) as [string, any][]) e.stats = { file: `${p.patch}/cn/${t}.stats.json`, units: statsSample.units.length, items: statsSample.items.length, traits: statsSample.traits.length, augments: statsSample.augments.length };
  }
  // Riot regions (current patch only, master bracket only, no history).
  if (!q.has('tftnoriot')) {
    const fetchedAt = stale ? old : new Date(Date.now() - 2 * 3600_000).toISOString();
    for (const [r, [boards, matches]] of Object.entries(RIOT_SAMPLE)) {
      const stats = riotStatsSample(r, cur.patch, fetchedAt);
      cur.sources[r] = {
        source: 'riot',
        statDate: '2026-12-13',
        fetchedAt,
        matches,
        bracketBasis: BASIS,
        tiers: { master: { file: `${cur.patch}/${r}/master.json`, boards, comps: 4, ranked: 4, rankFloor: 150, stats: { file: `${cur.patch}/${r}/master.stats.json`, units: stats.units.length, items: stats.items.length, traits: stats.traits.length, augments: 0 } } },
      };
    }
  }
  index.history = { cn: Object.fromEntries(Object.keys(cur.sources.cn.tiers).map((t) => [t, { file: `history/cn/${t}.json`, from: historySample.from, to: historySample.to, days: historySample.days.length }])) };
  if (stale) for (const p of index.patches) p.sources.cn.fetchedAt = old;
  if (cmd === 'tft_index') return { index, stale };
  if (cmd === 'tft_file') return { data: tftMockFile(String(a.path), stale, old), stale };
  if (a.region !== undefined && a.region !== 'cn') {
    if (!RIOT_SAMPLE[String(a.region)] || a.tier !== 'master' || String(a.patch) !== cur.patch) throw 'not found';
    return { data: riotTierSample(String(a.region), String(a.patch), stale ? old : new Date(Date.now() - 2 * 3600_000).toISOString()), stale };
  }
  // Other brackets reuse the sample with fewer comps.
  const tier = String(a.tier);
  const keep: Record<string, number> = { all: 12, master: 5, diamond: 7, gold_emerald: 9, below_gold: 10 };
  const ranked = (sample.comps as any[]).filter((c) => c.ranked).slice(0, keep[tier] ?? 12);
  const small = tier === 'all' ? (sample.comps as any[]).filter((c) => !c.ranked) : [];
  const entry = cur.sources.cn.tiers[tier];
  const data = {
    ...sample.header,
    patch: String(a.patch),
    ddVersion: String(a.patch) === '16.23' ? '16.23.1' : sample.header.ddVersion,
    tier,
    boards: entry?.boards ?? sample.header.boards,
    rankFloor: entry?.rankFloor ?? sample.header.rankFloor,
    baselinePlace: 3.52,
    fetchedAt: stale ? old : new Date(Date.now() - 3 * 3600_000).toISOString(),
    comps: q.has('tftempty') ? [] : [...ranked, ...small],
  };
  return { data, stale };
}

const REF_LANGS = ['en', 'es', 'fr', 'ja', 'ko', 'ru', 'zh', 'zh_tw'];
/**
 * A reference file (`<patch>/ref/<lang>.json`) for the standalone mock: zh is the whole set from Tencent's real
 * text, en is hand-written for the top comps only (the rest falls back to name tooltips). The other
 * languages are made from them: es/fr/ja use the English text, ru and fr double it (to try overflow),
 * ko leaves three unit abilities in Chinese (missing: 3), zh_tw is zh.
 */
function refSampleFile(patch: string, lang: string) {
  const zh = refSample.zh as any;
  const en = refSample.en as any;
  if (lang === 'zh' || lang === 'zh_tw') return { ...structuredClone(zh), patch, lang };
  const f = structuredClone(en);
  f.patch = patch;
  f.lang = lang;
  const longer = (x: any) => {
    for (const e of Object.values(x as Record<string, any>)) {
      if (e.text) e.text = `${e.text} ${e.text}`;
      if (e.ability?.text) e.ability.text = `${e.ability.text}<br><br>${e.ability.text}`;
      for (const b of e.breakpoints ?? []) b.text = `${b.text} ${b.text}`;
    }
  };
  if (lang === 'ru' || lang === 'fr') for (const k of ['units', 'traits', 'items', 'augments']) longer(f[k]);
  if (lang === 'ko') {
    f.missing = 3;
    for (const id of ['DA_Kobuko19', 'DA_Sona19', 'DA_Jax19']) f.units[id].ability = { ...f.units[id].ability, text: zh.units[id].ability.text };
  }
  return f;
}

/** A statistics, set or history file for the standalone mock: the committed samples, named for the path asked. */
function tftMockFile(path: string, stale: boolean, old: string) {
  const fetchedAt = stale ? old : new Date(Date.now() - 3 * 3600_000).toISOString();
  const patch = path.split('/')[0];
  const empty = new URLSearchParams(location.search).has('tftempty');
  if (path.endsWith('.stats.json')) {
    const region = path.split('/')[1];
    if (RIOT_SAMPLE[region]) return riotStatsSample(region, patch, stale ? old : new Date(Date.now() - 2 * 3600_000).toISOString());
    const tier = path.split('/')[2].replace('.stats.json', '');
    const keep: Record<string, number> = { all: 1, master: 0.4, diamond: 0.6, gold_emerald: 0.8, below_gold: 0.5 };
    const f = keep[tier] ?? 1;
    const part = <T,>(a: T[]) => a.slice(0, Math.max(1, Math.round(a.length * f)));
    return { ...statsSample, patch, tier, fetchedAt, units: empty ? [] : part(statsSample.units), items: empty ? [] : part(statsSample.items), traits: empty ? [] : statsSample.traits, augments: empty ? [] : statsSample.augments };
  }
  if (/\/ref\/[a-z_]+\.json$/.test(path)) return refSampleFile(patch, path.split('/')[2].replace('.json', ''));
  if (path.endsWith('/set.json')) return { ...setSample, patch, fetchedAt };
  const tier = path.split('/')[2].replace('.json', '');
  return { ...historySample, tier, fetchedAt, days: empty ? [] : historySample.days };
}

/**
 * ?standalone: no running debug app needed. A stub bootstrap (an idle client, or a TFT game with
 * ?tftgame) lets the TFT screens and the rail be checked on their own; League pages stay empty.
 */
const standalone = new URLSearchParams(location.search).has('standalone');
function stubBootstrap() {
  const tftGame = new URLSearchParams(location.search).has('tftgame');
  return {
    version: '0.0.0-preview',
    connected: tftGame,
    me: null,
    language: new URLSearchParams(location.search).get('lang') ?? 'en',
    riotStatus: 'none',
    update: { phase: 'idle', version: null, progress: null, error: null, checkedAt: null },
    updatedFrom: null,
    ingame: null,
    live: { phase: tftGame ? 'InProgress' : '', connected: tftGame, queueId: 1100, mode: tftGame ? 'TFT' : '', mapId: 22, teams: [], bench: [] },
    settings: { language: 'auto', hotkeyOverlay: 'Ctrl+Shift+M', hotkeySpells: 'Ctrl+Shift+S', openInChampSelect: true, showDuringLoading: true, spellsOnStart: false, autoImportRunes: false, autoImportItems: false, startWithWindows: false, checkUpdates: false, spellsPos: null, theme: 'graphite', customThemes: [], uiScale: 1, aramBracket: 'all', captureAugments: false, cardReader: false, matchView: 'overview', matchText: 'medium', matchDensity: 'detailed', overlaySize: 'regular', admin: !new URLSearchParams(location.search).has('noadmin'), autoAccept: 'off', overlayOpacity: 0, lockSpells: false, goldDiff: false },
  };
}

/**
 * ?standalone content: an admin copy whose edits stay in this page (nothing is published), with a
 * guide for the second comp, an outdated one for the third and one for the fourth under an older
 * id (to move). ?noguides starts empty, ?noadmin is a player's copy.
 */
let mockContent: any;
function standaloneContent(cmd: string, a: Record<string, unknown>) {
  const q = new URLSearchParams(location.search);
  if (!mockContent) {
    const sample0 = sample.comps as any[];
    const text = (en: string, zh: string) => ({ en, zh });
    const guideFor = (patch: string) => ({
      patch,
      updated: '2026-12-13T01:00:00Z',
      difficulty: 'medium',
      plan: [
        { stage: '2-1', action: 'level', level: 4, note: text('Level on time, keep winning', '准时升级') },
        { stage: '3-2', action: 'hold', level: null, note: text('Hold 50 gold, take the second augment', '') },
        { stage: '4-1', action: 'level', level: 8, note: text('Fast 8 and roll for the carry', '') },
        { stage: '4-1', action: 'roll', level: null, note: {} },
        { stage: '5-1', action: 'pivot', level: null, note: text('Sell the frontline if no 3-star', '') },
      ],
      early: [{ stage: '2-5', units: (sample0[1]?.builds?.[0]?.core ?? []).slice(0, 4), items: {} }],
      tips: { en: ['Contest the carry item first.', 'Play around the front row.'] },
      name: { en: 'Sona Rainbow' },
    });
    mockContent = { updated: '', builds: {}, itemTiers: {}, championTiersByBracket: {}, tftGuides: {} };
    if (!q.has('noguides')) {
      mockContent.tftGuides[sample0[1].id] = guideFor('16.24');
      mockContent.tftGuides[sample0[2].id] = { ...guideFor('16.23'), name: {} };
      mockContent.tftGuides[sample0[3].id.replace('.6+', '.5+')] = { ...guideFor('16.23'), name: {}, difficulty: 'hard' };
    }
  }
  if (cmd === 'content_status') return { publish: 'done', error: '', canEdit: !q.has('noadmin') };
  if (cmd === 'content') return structuredClone(mockContent);
  const e = a.edit as any;
  if (e.kind === 'tftGuide') {
    if (e.guide) mockContent.tftGuides[e.compId] = { ...e.guide, updated: new Date().toISOString() };
    else delete mockContent.tftGuides[e.compId];
  } else if (e.kind === 'renameTftGuide') {
    mockContent.tftGuides[e.to] = mockContent.tftGuides[e.from];
    delete mockContent.tftGuides[e.from];
  }
  return structuredClone(mockContent);
}

/** The pin of this page (the main window's Pin button works in memory), and the sample card for #tftcard. */
let memoryPin: unknown = null;
function samplePin() {
  const comp = (sample.comps as any[]).find((c) => c.positions?.boards?.length) ?? (sample.comps as any[])[1];
  const pin = pinFromComp({
    comp,
    patch: sample.header.patch,
    region: 'cn',
    tier: 'all',
    ddVersion: sample.header.ddVersion,
    lang: 'en',
    nameOf: () => '',
    costOf: () => 0,
    text: (k) => (en as Record<string, string>)[k] ?? '',
    set: setSample as any,
    guide: {
      patch: sample.header.patch,
      updated: '',
      difficulty: 'medium',
      plan: [],
      early: [],
      tips: { en: ['Contest the carry item first.', 'Play around the front row.'] },
      name: { en: 'Sample pinned comp' },
    },
  });
  return pin;
}

const label = ['#overlay', '#spells', '#cards', '#gold', '#tftcard'].includes(location.hash) ? location.hash.slice(1) : 'main';
mockWindows(label);
mockIPC(
  async (cmd, args) => {
    const a = (args ?? {}) as Record<string, unknown>;
    if (standalone && cmd === 'bootstrap') return stubBootstrap();
    if (standalone && ['content', 'content_status', 'edit_content'].includes(cmd)) return standaloneContent(cmd, a);
    if (standalone && !cmd.startsWith('tft_') && !cmd.startsWith('plugin:')) return null;
    switch (cmd) {
      case 'bootstrap':
        // The app may be restarting after a rebuild: wait for it.
        for (;;) {
          try {
            return await call(cmd);
          } catch {
            await new Promise((r) => setTimeout(r, 1000));
          }
        }
      case 'tft_pin_get':
        return memoryPin;
      case 'tft_pin_set':
        memoryPin = a.pin;
        return null;
      case 'tft_card_get':
        return standalone ? samplePin() : call(cmd);
      case 'fit_tft_card':
        return null;
      case 'tft_index':
      case 'tft_tier':
      case 'tft_file': {
        const realRef = /[?&]tftrefreal/.test(location.search) && cmd === 'tft_file' && /\/ref\/[a-z_]+\.json$/.test(String(a.path));
        if (/[?&]tftriotreal/.test(location.search) || realRef) {
          const path = cmd === 'tft_index' ? 'index.json' : cmd === 'tft_tier' ? `${a.patch}/${a.region}/${a.tier}.json` : String(a.path);
          const r = await fetch(`https://raw.githubusercontent.com/mattcui951/mattofessor/tft/${path}`);
          if (!r.ok) throw `not found (${r.status})`;
          const data = await r.json();
          return cmd === 'tft_index' ? { index: data, stale: false } : { data, stale: false };
        }
        if (standalone || /[?&]tft(stale|offline|empty|noaug|riotflag|noriot|riotreal|refreal|noref|refoff)/.test(location.search)) return tftMock(cmd, a);
        if (cmd === 'tft_file') return call(cmd, { path: a.path });
        return cmd === 'tft_index' ? call(cmd) : call(cmd, { patch: a.patch, region: a.region, tier: a.tier });
      }
      case 'live_state':
      case 'taken_augments':
      case 'card_offer':
      case 'rift_tiers':
      case 'toggle_overlay':
      case 'toggle_spells':
        return call(cmd);
      case 'static_data':
        return call(cmd, { lang: a.lang });
      case 'profile':
        return call(cmd, { puuid: a.puuid });
      case 'profile_saved':
      case 'profile_quick':
        return call(cmd, { puuid: a.puuid });
      case 'search':
        return call(cmd, { riotId: a.riotId });
      case 'game':
        return call(cmd, { gameId: a.gameId });
      case 'game_timeline':
        throw new Error('Timeline unavailable in the browser preview');
      case 'coach_provider':
        return null; // Timeline and model calls are desktop-only.
      case 'game_scores':
        return call('scores', { gameId: a.gameId });
      case 'player_scores':
        return call(cmd, { puuid: a.puuid, gameIds: (a.gameIds as number[]).join(',') });
      case 'build':
        return call(cmd, { championId: a.championId, role: a.role, mode: a.mode });
      case 'aram_overview':
        return call(cmd, { bracket: a.bracket });
      case 'aram_champion':
        return call(cmd, { championId: a.championId, bracket: a.bracket });
      case 'augment_names':
        return call(cmd, { lang: a.lang });
      case 'aram_items':
        return call(cmd, { bracket: a.bracket, patch: a.patch });
      case 'game_data':
      case 'content':
      case 'content_status':
      case 'champion_keywords':
        return call(cmd);
      case 'aram_board':
      case 'aram_augment_board':
        return call(cmd, { patch: a.patch, bracket: a.bracket });
      case 'aram_combos':
        return call(cmd, { patch: a.patch, bracket: a.bracket, minGames: a.minGames, sort: a.sort, champions: (a.champions as number[]).join(','), augments: (a.augments as number[]).join(',') });
      case 'aram_champion_page':
        return call(cmd, { championId: a.championId, patch: a.patch, bracket: a.bracket });
      case 'aram_picks':
        return call(cmd, { championId: a.championId, bracket: a.bracket });
      case 'import_build':
        return call(cmd, { championId: a.championId, role: a.role, mode: a.mode, runes: a.runes, items: a.items });
      case 'check_update':
        return call(cmd);
      case 'edit_content':
        return call(cmd, { edit: JSON.stringify(a.edit) });
      case 'set_riot_key':
        return call(cmd, { key: a.key });
      case 'fit_overlay':
      case 'fit_spells':
        console.info('[preview] fit_overlay', a.height);
        return null;
      case 'plugin:event|listen':
        return 0;
      default:
        console.info('[preview] ignored', cmd, a);
        return null;
    }
  },
  { shouldMockEvents: true },
);

// Live updates: poll the bridge and replay them as the app's events.
let last = '';
setInterval(async () => {
  try {
    const s = await call('live_state');
    const text = JSON.stringify(s);
    if (text === last) return;
    last = text;
    await emit('live', s.live);
    if (s.ingame) await emit('ingame', s.ingame);
  } catch {
    /* app not running */
  }
}, 1000);
