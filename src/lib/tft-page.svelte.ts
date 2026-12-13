/**
 * What the Units, Items, Traits, Augments and Trends pages share: the picked patch and bracket
 * (route, then the last pick, then the current patch), the loads they need, the address that keeps
 * the picks over a reload, and the one state a page is in. Called while a page is created.
 */
import { untrack } from 'svelte';
import { i18n } from './i18n.svelte';
import { app, go, type Route } from './state.svelte';
import { comparePatch, TFT_TIERS, type TftBracket } from './tft';
import { loadHistory, loadNames, loadSet, loadStats, loadTftIndex, loadTier, savedPick, savePick, sectionOn, setState, statsState, tft, historyState, tierState } from './tft.svelte';
import { TFT_FLAG, tftPath, type TftPageRoute } from './tft-stats';

type Need = { stats?: boolean; set?: boolean; history?: boolean; tier?: boolean };

export function tftPage(name: TftPageRoute['name'], props: () => { patch?: string; tier?: TftBracket }, need: Need) {
  loadTftIndex();
  const saved = savedPick();
  const patches = $derived((tft.index?.patches.map((p) => p.patch) ?? []).sort(comparePatch));
  const patch = $derived.by(() => {
    const p = props().patch;
    return p && patches.includes(p) ? p : saved.patch && patches.includes(saved.patch) ? saved.patch : (tft.index?.current ?? patches[0] ?? '');
  });
  const tier = $derived<TftBracket>(props().tier && TFT_TIERS.includes(props().tier!) ? props().tier! : (saved.tier ?? 'all'));
  const ddVersion = $derived(tft.index?.patches.find((p) => p.patch === patch)?.ddVersion ?? '');
  const ready = $derived(Boolean(tft.index && !tft.tooNew && patch));

  $effect(() => {
    i18n.lang;
    if (ddVersion) untrack(() => loadNames(ddVersion));
  });
  $effect(() => {
    if (!ready) return;
    untrack(() => {
      if (need.stats) loadStats(patch, tier);
      if (need.set) loadSet(patch);
      if (need.history) loadHistory(tier);
      if (need.tier) loadTier(patch, tier);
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
    get ready() {
      return ready;
    },
    get on() {
      return sectionOn(TFT_FLAG[name]);
    },
    get stats() {
      return statsState(patch, tier);
    },
    get set() {
      return setState(patch);
    },
    get history() {
      return historyState(tier);
    },
    get tierData() {
      return tierState(patch, tier);
    },
    /** Keeps the picks in the address, so a reload comes back to them (no history entry). */
    sync(route: TftPageRoute) {
      if (app.route.name !== name) return;
      try {
        history.replaceState(null, '', tftPath(route));
      } catch {
        /* no address to keep */
      }
    },
    /** Opens the page with other picks (a history entry, so Back returns). */
    pick(next: TftPageRoute) {
      if ('patch' in next || 'tier' in next) savePick({ patch: (next as { patch?: string }).patch ?? patch, tier: next.tier ?? tier });
      go(next as Route);
    },
    refresh() {
      loadTftIndex(true);
      if (!patch) return;
      if (need.stats) loadStats(patch, tier, true);
      if (need.set) loadSet(patch, true);
      if (need.history) loadHistory(tier, true);
      if (need.tier) loadTier(patch, tier, true);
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
