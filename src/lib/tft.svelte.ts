/**
 * TFT mode state: the published index and tier files (through the backend), names and icons
 * from TFT Data Dragon at the data's version in the UI language, and the player's favourite and
 * hidden comps. Pure helpers are in `tft.ts`.
 */
import { api } from './api';
import { cached, show } from './cache';
import { compact } from './format';
import { adminMode } from './content.svelte';
import { i18n, t } from './i18n.svelte';
import { locale } from './locales';
import { refFile, refLang, type TftRef } from './tft-ref';
import { availableRegions, historyPath, isRiotRegion, readStoredRegion, resolveRegion, setPath, statsPath, tierEntry, TFT_SCHEMA, TFT_TIERS, type NameOf, type TftBracket, type TftHistory, type TftIndex, type TftSet, type TftStats, type TftTierData } from './tft';

const CDN = 'https://ddragon.leagueoflegends.com/cdn';
/** The files change about daily; asking again after 10 minutes is cheap (the backend has its own copy). */
const TTL = 10 * 60_000;

export const tft = $state({
  index: null as TftIndex | null,
  indexStale: false,
  /** The index could not be loaded and nothing is saved. */
  indexError: null as string | null,
  /** The index is a newer format than this app reads. */
  tooNew: false,
  loaded: false,
});

// ---- region -----------------------------------------------------------------------------

/** The region picked last (kept in localStorage); what is shown is `currentRegion()`, which checks it is on offer. */
const region = $state({ stored: readStoredRegion(typeof localStorage === 'undefined' ? undefined : localStorage) });

/** The regions on offer now: CN, plus the Riot ones when the admin switch or the index's flag allows (see `availableRegions`). */
export const regionsOffered = () => availableRegions(tft.index, adminMode());
/** The region shown: the stored one when on offer, else CN. */
export const currentRegion = () => resolveRegion(region.stored, regionsOffered());

export function setRegion(r: string) {
  region.stored = r;
  try {
    localStorage.setItem('tft-region', r);
  } catch {
    /* this session only */
  }
}

/** The label of a region in the picker. */
export const regionLabel = (r: string) => t(`tft.region.${r}`);

/** The bracket options of the picker: CN has five, a Riot region only its Master+ (with its boards). */
export function bracketOptions(patch: string, r: string): { value: TftBracket; label: string; disabled: boolean }[] {
  return (isRiotRegion(r) ? (['master'] as const) : TFT_TIERS).map((b) => {
    const e = tierEntry(tft.index, patch, r, b);
    return { value: b, label: e ? t('tft.tierBoards', t(`tft.tier.${b}`), compact(e.boards)) : t('tft.tierNone', t(`tft.tier.${b}`)), disabled: !e };
  });
}

/** What the index says about how a Riot region's players were found (English from the pipeline), in the UI language when known. */
export function basisText(basis: string | undefined): string {
  if (!basis) return '';
  return /^found through master\+ ladder players/i.test(basis) ? t('tft.basis.master') : basis;
}

export type TierState = { status: 'loading' | 'ok' | 'error' | 'tooNew' | 'missing'; data?: TftTierData; stale?: boolean; error?: string };
/** One entry per `patch/tier`, filled as brackets are opened. */
export const tiers = $state<Record<string, TierState>>({});

const key = (patch: string, r: string, tier: TftBracket) => `${patch}/${r}/${tier}`;
export const tierState = (patch: string, r: string, tier: TftBracket): TierState | undefined => tiers[key(patch, r, tier)];

const errText = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message : JSON.stringify(e));

export function loadTftIndex(force = false) {
  if (force) tft.loaded = false;
  const set = (r: { index: TftIndex; stale: boolean }) => {
    tft.tooNew = (r.index.schema ?? 0) > TFT_SCHEMA;
    tft.index = r.index;
    tft.indexStale = r.stale;
    tft.indexError = null;
    tft.loaded = true;
  };
  show(
    'tft:index',
    force ? 0 : TTL,
    () => api.tftIndex(),
    set,
    (e) => {
      tft.indexError = errText(e);
      tft.loaded = true;
    },
  );
}

/** Loads a bracket's comps into `tiers` (once; `force` asks again, for the Try again button). */
export async function loadTier(patch: string, r: string, tier: TftBracket, force = false) {
  const k = key(patch, r, tier);
  const have = tiers[k];
  if (have?.status === 'loading') return;
  // A Riot region the index does not list for this patch has no file to ask for.
  if (isRiotRegion(r) && tft.index && !tierEntry(tft.index, patch, r, tier)) {
    tiers[k] = { status: 'missing' };
    return;
  }
  // A shown bracket is checked again quietly (the session cache decides if that asks the backend).
  if (have?.status !== 'ok') tiers[k] = { status: 'loading', data: have?.data, stale: have?.stale };
  try {
    const res = await cached(`tft:tier:${k}`, force ? 0 : TTL, () => api.tftTier(patch, r, tier));
    tiers[k] = (res.data.schema ?? 0) > TFT_SCHEMA ? { status: 'tooNew' } : { status: 'ok', data: res.data, stale: res.stale };
  } catch (e) {
    const msg = errText(e);
    // A bracket the published index does not list is a missing one, not a failure.
    tiers[k] = /not[- ]found|no such|missing|404/i.test(msg) ? { status: 'missing', error: msg } : { status: 'error', error: msg };
  }
}

export type FileState<T> = { status: 'loading' | 'ok' | 'error' | 'tooNew' | 'missing'; data?: T; stale?: boolean; error?: string };
/** Statistics per `patch/tier`, set data per patch, history per tier: filled as pages ask. */
export const statsStates = $state<Record<string, FileState<TftStats>>>({});
export const setStates = $state<Record<string, FileState<TftSet>>>({});
export const historyStates = $state<Record<string, FileState<TftHistory>>>({});

export const statsState = (patch: string, r: string, tier: TftBracket) => statsStates[key(patch, r, tier)];
export const setState = (patch: string) => setStates[patch];
export const historyState = (r: string, tier: TftBracket) => historyStates[`${r}/${tier}`];

/** Loads one listed file into `store[k]`; no path (the index does not list it) is a missing file, not a failure. */
async function loadListed<T extends { schema: number }>(store: Record<string, FileState<T>>, k: string, path: string | undefined, force: boolean) {
  const have = store[k];
  if (have?.status === 'loading') return;
  if (!path) {
    store[k] = { status: 'missing' };
    return;
  }
  if (have?.status !== 'ok') store[k] = { status: 'loading', data: have?.data, stale: have?.stale };
  try {
    const r = await cached(`tft:file:${path}`, force ? 0 : TTL, () => api.tftFile<T>(path));
    store[k] = (r.data.schema ?? 0) > TFT_SCHEMA ? { status: 'tooNew' } : { status: 'ok', data: r.data, stale: r.stale };
  } catch (e) {
    const msg = errText(e);
    store[k] = /not[- ]found|no such|missing|404|not listed/i.test(msg) ? { status: 'missing', error: msg } : { status: 'error', error: msg };
  }
}

/** A bracket's unit, item, trait and augment statistics (once; `force` asks again). Needs the index loaded. */
export const loadStats = (patch: string, r: string, tier: TftBracket, force = false) => loadListed(statsStates, key(patch, r, tier), statsPath(tft.index, patch, r, tier), force);
/** A patch's static set data (units, traits, recipes, augments). */
export const loadSet = (patch: string, force = false) => loadListed(setStates, patch, setPath(tft.index, patch), force);
/** A bracket's daily history, across patches. */
export const loadHistory = (r: string, tier: TftBracket, force = false) => loadListed(historyStates, `${r}/${tier}`, historyPath(tft.index, r, tier), force);

/** A bracket the index lists for a region and patch (the picker shows these). */
export const entryOf = (patch: string, r: string, tier: TftBracket) => tierEntry(tft.index, patch, r, tier);

/** The index's entry for a region and patch (matches, how its players were found). */
export const sourceOf = (patch: string, r: string) => tft.index?.patches.find((p) => p.patch === patch)?.sources[r];

/** Whether a section is on: only an explicit `false` in the index turns it off. */
export function sectionOn(section: string): boolean {
  return tft.index?.flags?.[section] !== false;
}

// ---- reference texts ------------------------------------------------------------------

/** The reference file in use: the UI language's (English when that one is not published) for the page's patch. */
export const tftRef = $state({
  patch: '',
  /** The file's language (`en` when the UI language had none). */
  lang: '',
  /** Texts the file still has in Chinese. */
  missing: 0,
  data: null as TftRef | null,
  status: 'idle' as 'idle' | 'loading' | 'ok' | 'error',
});
let refToken = 0;

/**
 * Loads `<patch>/ref/<lang>.json` for the UI language (cached like the other files; call again when
 * the language changes). Nothing is loaded when the index lists none or its `ref` flag is off.
 */
export async function loadRef(patch: string, force = false) {
  const f = refFile(tft.index, patch, refLang(i18n.lang));
  const token = ++refToken;
  if (!f) {
    tftRef.data = null;
    tftRef.status = 'idle';
    return;
  }
  if (!force && tftRef.status === 'ok' && tftRef.patch === patch && tftRef.lang === f.lang) return;
  tftRef.status = 'loading';
  try {
    const r = await cached(`tft:file:${f.path}`, force ? 0 : TTL, () => api.tftFile<TftRef>(f.path));
    if (token !== refToken) return;
    if ((r.data.schema ?? 0) > TFT_SCHEMA) throw new Error('too new');
    tftRef.data = r.data;
    tftRef.patch = patch;
    tftRef.lang = f.lang;
    tftRef.missing = r.data.missing ?? f.missing;
    tftRef.status = 'ok';
  } catch {
    if (token !== refToken) return;
    tftRef.data = null;
    tftRef.status = 'error';
  }
}

/** The reference texts to show now, or null (not loaded, none published, or switched off by the index's `ref` flag). */
export function refData(): TftRef | null {
  return tft.index?.flags?.ref === false ? null : tftRef.data;
}

// ---- names and icons -------------------------------------------------------------------

type Entry = { name: string; image: string; cost?: number };
type Kind = 'unit' | 'trait' | 'item' | 'augment';
const FILES: Record<Kind, { file: string; dir: string }> = {
  unit: { file: 'tft-champion', dir: 'tft-champion' },
  trait: { file: 'tft-trait', dir: 'tft-trait' },
  item: { file: 'tft-item', dir: 'tft-item' },
  augment: { file: 'tft-augments', dir: 'tft-augment' },
};

export const names = $state({
  /** `version|locale` the maps below are for. */
  key: '',
  version: '',
  maps: { unit: {}, trait: {}, item: {}, augment: {} } as Record<Kind, Record<string, Entry>>,
});

const asked = new Map<string, Promise<void>>();
let requestedNames = '';

async function fetchKind(v: string, loc: string, kind: Kind): Promise<Record<string, Entry>> {
  const get = async (l: string) => {
    const r = await fetch(`${CDN}/${v}/data/${l}/${FILES[kind].file}.json`);
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()) as { data: Record<string, { name: string; cost?: number; tier?: number; image: { full: string; icon?: string } }> };
  };
  let d;
  try {
    d = await get(loc);
  } catch {
    d = await get('en_US');
  }
  return Object.fromEntries(
    Object.entries(d.data).map(([id, e]) => [id, { name: e.name, image: kind === 'unit' ? (e.image.icon ?? e.image.full) : e.image.full, cost: e.cost ?? e.tier }]),
  );
}

/** Names and icons for a Data Dragon version, in the UI language. */
export function loadNames(version: string, force = false) {
  const loc = locale(i18n.lang).tag.replace('-', '_');
  const k = `${version}|${loc}`;
  requestedNames = k;
  if (!force && names.key === k) return;
  let p = asked.get(k);
  if (!p) {
    const fetchOrKeep = (kind: Kind) => fetchKind(version, loc, kind).catch(() => names.key === k ? names.maps[kind] : {});
    p = Promise.all((Object.keys(FILES) as Kind[]).map(fetchOrKeep)).then(([unit, trait, item, augment]) => {
      if (requestedNames !== k) return;
      names.maps = { unit, trait, item, augment };
      names.version = version;
      names.key = k;
    });
    asked.set(k, p);
    p.finally(() => asked.delete(k));
  }
}

/** The name of an id in the UI language; '' while loading or for an unknown id (callers show the id). */
export const nameOf: NameOf = (kind, id) => names.maps[kind][id]?.name ?? '';

/** Name for display: the id itself when unknown, never a crash. */
export function label(kind: Kind, id: string): string {
  return nameOf(kind, id) || id;
}

export function iconOf(kind: Kind, id: string): string | null {
  const e = names.maps[kind][id];
  return e && names.version ? `${CDN}/${names.version}/img/${FILES[kind].dir}/${e.image}` : null;
}

/** A unit's cost (1 to 5), 0 when unknown. */
export function costOf(unit: string): number {
  return names.maps.unit[unit]?.cost ?? 0;
}

/** An item kind's name in the UI language (the plain kind is called completed). */
export const kindLabel = (k: string) => (k === 'item' ? t('tft.kindCompleted') : t(`tft.kind.${k}`));

/** An item's kind from its id (the files name emblems and radiants by suffix). */
export function itemKind(id: string): 'emblem' | 'radiant' | 'component' | 'item' {
  if (id.endsWith('_Emblem')) return 'emblem';
  if (id.endsWith('_Radiant')) return 'radiant';
  if (id.startsWith('DA_Component_')) return 'component';
  return 'item';
}

// ---- favourites and hidden comps -------------------------------------------------------

function read(k: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function write(k: string, v: string[]) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* this session only */
  }
}

export const marks = $state({ fav: read('tft-fav'), hidden: read('tft-hidden') });

export function toggleMark(list: 'fav' | 'hidden', id: string) {
  marks[list] = marks[list].includes(id) ? marks[list].filter((x) => x !== id) : [...marks[list], id];
  write(list === 'fav' ? 'tft-fav' : 'tft-hidden', marks[list]);
}

/** The bracket and patch picked last (the page opens on them). */
export function savedPick(): { patch?: string; tier?: TftBracket } {
  try {
    const pick = JSON.parse(localStorage.getItem('tft-pick') ?? '{}');
    return {
      patch: typeof pick?.patch === 'string' ? pick.patch : undefined,
      tier: TFT_TIERS.find((b) => b === pick?.tier),
    };
  } catch {
    return {};
  }
}
export function savePick(p: { patch?: string; tier?: TftBracket }) {
  try {
    localStorage.setItem('tft-pick', JSON.stringify(p));
  } catch {
    /* this session only */
  }
}
