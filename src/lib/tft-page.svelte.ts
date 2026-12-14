/**
 * What the TFT pages share: the picked patch and bracket
 * (route, then the last pick, then the current patch), the loads they need, the address that keeps
 * the picks over a reload, and the one state a page is in. Called while a page is created.
 */
import { untrack } from 'svelte';
import { i18n } from './i18n.svelte';
import { app, go, type Route } from './state.svelte';
import { loadContent } from './content.svelte';
import { bracketFor, comparePatch, isRiotRegion, TFT_TIERS, type TftBracket } from './tft';
import { currentRegion, loadHistory, loadNames, loadRef, loadSet, loadStats, loadTftIndex, loadTier, savedPick, savePick, sectionOn, setState, statsState, tft, historyState, tierState } from './tft.svelte';
import { TFT_FLAG, tftPath, type TftPageRoute } from './tft-stats';

type Need = { stats?: boolean; set?: boolean; history?: boolean; tier?: boolean };

export function tftPage(name: TftPageRoute['name'], props: () => { patch?: string; tier?: TftBracket }, need: Need) {
  loadTftIndex();
  loadContent();
  const saved = savedPick();
  const patches = $derived((tft.index?.patches.map((p) => p.patch) ?? []).sort(comparePatch));
  const patch = $derived.by(() => {
    const p = props().patch;
    return p && patches.includes(p) ? p : saved.patch && patches.includes(saved.patch) ? saved.patch : (tft.index?.current ?? patches[0] ?? '');
  });
  const region = $derived(currentRegion());
  /** The bracket picked for CN (the route's, then the last pick); kept while a Riot region shows, so CN comes back as it was. */
  const cnTier = $derived<TftBracket>(props().tier && TFT_TIERS.includes(props().tier!) ? props().tier! : (saved.tier ?? 'all'));
  const tier = $derived(bracketFor(region, cnTier));
  const ddVersion = $derived(tft.index?.patches.find((p) => p.patch === patch)?.ddVersion ?? '');
  const ready = $derived(Boolean(tft.index && !tft.tooNew && patch));

  $effect(() => {
    i18n.lang;
    if (ddVersion) untrack(() => loadNames(ddVersion));
  });
  $effect(() => {
    i18n.lang;
    const p = patch;
    if (ready) untrack(() => loadRef(p));
  });
  $effect(() => {
    if (!ready) return;
    // Track the selection, but not the cache entries the loaders update.
    const p = patch;
    const r = region;
    const b = tier;
    untrack(() => {
      if (need.stats) loadStats(p, r, b);
      if (need.set) loadSet(p);
      if (need.history) loadHistory(r, b);
      if (need.tier) loadTier(p, r, b);
    });
  });

  return {
    get patches() {
      return patches;
    },
    get patch() {
      return patch;
    },
    get tier() {
      return tier;
    },
    get region() {
      return region;
    },
    get ready() {
      return ready;
    },
    get on() {
      return sectionOn(TFT_FLAG[name]);
    },
    get stats() {
      return statsState(patch, region, tier);
    },
    get set() {
      return setState(patch);
    },
    get history() {
      return historyState(region, tier);
    },
    get tierData() {
      return tierState(patch, region, tier);
    },
    /** Keeps the picks in the address, so a reload comes back to them (no history entry). */
    sync(route: TftPageRoute) {
      if (app.route.name !== name) return;
      try {
        history.replaceState(null, '', tftPath('tier' in route && isRiotRegion(region) ? { ...route, tier: cnTier } : route));
      } catch {
        /* no address to keep */
      }
    },
    /** Opens the page with other picks (a history entry, so Back returns). */
    pick(next: TftPageRoute) {
      // A Riot region has one bracket: the CN pick stays as it was.
      const to = isRiotRegion(region) && 'tier' in next ? ({ ...next, tier: cnTier } as TftPageRoute) : next;
      if ('patch' in to || 'tier' in to) savePick({ patch: (to as { patch?: string }).patch ?? patch, tier: to.tier ?? cnTier });
      go(to as Route);
    },
    refresh() {
      loadTftIndex(true);
      if (!patch) return;
      if (ddVersion) loadNames(ddVersion, true);
      loadRef(patch, true);
      if (need.stats) loadStats(patch, region, tier, true);
      if (need.set) loadSet(patch, true);
      if (need.history) loadHistory(region, tier, true);
      if (need.tier) loadTier(patch, region, tier, true);
    },
  };
}

/** What the Item Assistant holds (completed items and components), kept while the app runs so it carries from unit to unit. */
export const assistant = $state({ held: [] as string[] });
export const MAX_HELD = 9;
export function hold(id: string) {
  if (assistant.held.length < MAX_HELD) assistant.held = [...assistant.held, id];
}
export function drop(id: string) {
  const i = assistant.held.indexOf(id);
  if (i >= 0) assistant.held = assistant.held.filter((_, k) => k !== i);
}
export function clearHeld() {
  assistant.held = [];
}
