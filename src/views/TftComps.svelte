<script lang="ts" module>
  import type { TftSort } from '../lib/tft';

  // What the page shows, kept while the app runs: back to this page lands on the same filters.
  let sort = $state<TftSort>('place');
  let query = $state('');
  let favOnly = $state(false);
  let showSmall = $state(false);
</script>

<script lang="ts">
  /**
   * TFT comps, MetaTFT style: the current patch and rank bracket, comps with tier, plan, traits,
   * units and numbers (each with its sample size), and a detail under the one opened. Data is
   * CN (Tencent), or a Riot region when the picker offers one (admin, or Riot's regions switched on in
   * the index); the freshness line and the caveats say which.
   */
  import '../components/tft/tft.css';
  import Icon from '../components/Icon.svelte';
  import Select from '../components/Select.svelte';
  import Toggle from '../components/Toggle.svelte';
  import TftCompRow from '../components/tft/TftCompRow.svelte';
  import TftDetail from '../components/tft/TftDetail.svelte';
  import TftFreshness from '../components/tft/TftFreshness.svelte';
  import TftPinBar from '../components/tft/TftPinBar.svelte';
  import TftRegionPicker from '../components/tft/TftRegionPicker.svelte';
  import TftLegal from '../components/tft/TftLegal.svelte';
  import { loadPin } from '../lib/tft-pin.svelte';
  import { num } from '../lib/format';
  import { loadContent } from '../lib/content.svelte';
  import { i18n, t } from '../lib/i18n.svelte';
  import { app, go } from '../lib/state.svelte';
  import { baseline, bracketFor, comparePatch, isRiotRegion, searchComps, sortComps, TFT_SORTS, TFT_TIERS, type TftBracket } from '../lib/tft';
  import { basisText, bracketOptions as bracketOptionsOf, currentRegion, loadNames, loadRef, loadTftIndex, loadTier, marks, nameOf, savedPick, savePick, tft, tierState } from '../lib/tft.svelte';
  import { tick, untrack } from 'svelte';

  let { patch: routePatch, tier: routeTier, comp: openId }: { patch?: string; tier?: TftBracket; comp?: string } = $props();

  loadTftIndex();
  loadContent();
  loadPin();
  const saved = savedPick();

  const patches = $derived((tft.index?.patches.map((p) => p.patch) ?? []).sort(comparePatch));
  const patch = $derived(routePatch && patches.includes(routePatch) ? routePatch : saved.patch && patches.includes(saved.patch) ? saved.patch : (tft.index?.current ?? patches[0] ?? ''));
  const region = $derived(currentRegion());
  /** The bracket picked for CN; a Riot region shows Master+ only and leaves this as it was. */
  const cnTier = $derived<TftBracket>(routeTier && TFT_TIERS.includes(routeTier) ? routeTier : (saved.tier ?? 'all'));
  const tier = $derived(bracketFor(region, cnTier));
  const ddVersion = $derived(tft.index?.patches.find((p) => p.patch === patch)?.ddVersion ?? '');

  const state = $derived(patch ? tierState(patch, region, tier) : undefined);
  const data = $derived(state?.data);
  const base = $derived(data ? (data.baselinePlace ?? baseline(data.comps)) : 4.5);

  $effect(() => {
    i18n.lang;
    if (ddVersion) untrack(() => loadNames(ddVersion));
  });
  $effect(() => {
    i18n.lang;
    if (patch && tft.index && !tft.tooNew) untrack(() => loadRef(patch));
  });
  $effect(() => {
    const r = region;
    if (patch && tft.index && !tft.tooNew) untrack(() => loadTier(patch, r, tier));
  });
  // The picks live in the address too, so a reload comes back to them.
  $effect(() => {
    if (!patch || app.route.name !== 'tftComps') return;
    try {
      history.replaceState(null, '', `#/tft/comps/${patch}/${cnTier}/${openId ? encodeURIComponent(openId) : ''}`);
    } catch {
      /* no address to keep */
    }
  });

  function pick(next: { patch?: string; tier?: TftBracket; comp?: string }) {
    const p = next.patch ?? patch;
    const tr = isRiotRegion(region) ? cnTier : (next.tier ?? tier);
    savePick({ patch: p, tier: tr });
    go({ name: 'tftComps', patch: p, tier: tr, comp: next.comp });
  }

  async function toggle(id: string) {
    const opening = openId !== id;
    pick({ comp: opening ? id : undefined });
    if (opening) {
      await tick();
      document.getElementById(`tft-${CSS.escape(id)}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  const hiddenHere = $derived((data?.comps ?? []).filter((c) => marks.hidden.includes(c.id)).length);
  const rows = $derived.by(() => {
    if (!data) return [];
    // `nameOf` reads the loaded names, so the list searches in the UI language once they arrive.
    let list = data.comps.filter((c) => !marks.hidden.includes(c.id) && (showSmall || c.ranked || c.id === openId));
    if (favOnly) list = list.filter((c) => marks.fav.includes(c.id));
    return sortComps(searchComps(list, query, nameOf), sort);
  });
  const smallHidden = $derived(!showSmall && data ? data.comps.filter((c) => !c.ranked && !marks.hidden.includes(c.id)).length : 0);

  const sortLabel = (s: TftSort) => t(`tft.sort.${s}`);
  const bracketOptions = $derived(bracketOptionsOf(patch, region));
  const basis = $derived(isRiotRegion(region) ? basisText(data?.bracketBasis ?? tft.index?.patches.find((p) => p.patch === patch)?.sources[region]?.bracketBasis) : '');

  function refresh() {
    loadTftIndex(true);
    if (patch) loadTier(patch, region, tier, true);
  }
  function restoreHidden() {
    for (const c of data?.comps ?? []) if (marks.hidden.includes(c.id)) marks.hidden = marks.hidden.filter((x) => x !== c.id);
    try {
      localStorage.setItem('tft-hidden', JSON.stringify(marks.hidden));
    } catch {
      /* this session only */
    }
  }
  const SORT_COLS: { s: TftSort; key: string }[] = [
    { s: 'place', key: 'tft.avgPlace' },
    { s: 'top4', key: 'tft.top4' },
    { s: 'top1', key: 'tft.win' },
    { s: 'playRate', key: 'tft.playShort' },
    { s: 'boards', key: 'tft.boards' },
  ];
</script>

<div class="page">
  <header class="head">
    <div class="title">
      {#if patch}<div class="label">{t('tft.kicker', data?.set ?? tft.index?.patches[0]?.set ?? '', patch)}</div>{/if}
      <h2>{t('tft.title')}</h2>
      {#if data}<TftFreshness {data} stale={Boolean(state?.stale || tft.indexStale)} onrefresh={refresh} />{/if}
    </div>
  </header>

  <div class="pinwrap"><TftPinBar /></div>

  {#if tft.index && !tft.tooNew}
    <div class="bar">
      <div class="ctl w-patch"><Select label={t('tft.patch')} value={patch} options={patches.map((p) => ({ value: p, label: p === tft.index?.current ? t('tft.patchNow', p) : p }))} onchange={(p) => pick({ patch: p, comp: undefined })} /></div>
      <TftRegionPicker />
      <div class="ctl w-bracket"><Select label={t('tft.bracket')} value={tier} options={bracketOptions} onchange={(b) => pick({ tier: b, comp: undefined })} /></div>
      {#if basis}<span class="basis" title={basis}>{basis}</span>{/if}
      <div class="ctl w-sort"><Select label={t('tft.sortBy')} value={sort} options={TFT_SORTS.map((s) => ({ value: s, label: t('tft.sortLabel', sortLabel(s)) }))} onchange={(s) => (sort = s)} /></div>
      <label class="search">
        <Icon name="search" size={15} />
        <input class="field" bind:value={query} placeholder={t('tft.search')} aria-label={t('tft.search')} spellcheck="false" autocomplete="off" />
      </label>
      <button class="icon-btn" class:on={favOnly} aria-pressed={favOnly} title={t('tft.favOnly')} aria-label={t('tft.favOnly')} onclick={() => (favOnly = !favOnly)}><Icon name={favOnly ? 'star-on' : 'star'} size={17} /></button>
      <span class="tg"><Toggle label={t('tft.showSmall')} checked={showSmall} onchange={(v) => (showSmall = v)} /><span class="tgl" title={t('tft.showSmallTip')}>{t('tft.showSmall')}</span></span>
    </div>
  {/if}

  <div class="scroll">
    {#if tft.tooNew || state?.status === 'tooNew'}
      <div class="empty"><Icon name="download" size={30} /><h3>{t('tft.tooNew')}</h3><p>{t('tft.tooNewHint')}</p></div>
    {:else if tft.indexError && !tft.index}
      <div class="empty">
        <Icon name="warn" size={30} /><h3>{t('tft.offline')}</h3><p>{t('tft.offlineHint')}</p>
        <p class="err">{tft.indexError}</p>
        <button class="btn" onclick={refresh}><Icon name="refresh" size={15} />{t('common.retry')}</button>
      </div>
    {:else if !tft.index}
      <div class="wait" aria-busy="true" aria-label={t('common.loading')}>{#each Array(8) as _, i (i)}<span class="skel" style="height:74px"></span>{/each}</div>
    {:else if !data && (!state || state.status === 'loading')}
      <div class="wait" aria-busy="true" aria-label={t('common.loading')}>{#each Array(8) as _, i (i)}<span class="skel" style="height:74px"></span>{/each}</div>
    {:else if state?.status === 'error' && !data}
      <div class="empty"><Icon name="warn" size={30} /><h3>{t('tft.bracketError')}</h3><p class="err">{state.error}</p><button class="btn" onclick={refresh}><Icon name="refresh" size={15} />{t('common.retry')}</button></div>
    {:else if state?.status === 'missing' || (data && data.comps.length === 0)}
      <div class="empty"><Icon name="grid" size={30} /><h3>{t('tft.emptyBracket')}</h3><p>{isRiotRegion(region) ? t('tft.emptyRiotHint') : t('tft.emptyBracketHint')}</p></div>
    {:else if data}
      <div class="cols-wrap">
        <div class="cols" aria-hidden="true">
          <span></span><span class="l">{t('tft.comp')}</span><span></span>
          {#each SORT_COLS as c (c.s)}
            <button class="h" class:on={sort === c.s} title={c.s === 'top1' ? t('tft.winTip2') : t('tft.sortBy2', t(c.key))} tabindex="-1" onclick={() => (sort = c.s)}>{t(c.key)}</button>
          {/each}
        </div>
        <span></span>
      </div>
      <div class="list" style="--cols:30px 120px minmax(0,1fr) 70px 52px 46px 50px 58px">
        {#each rows as c (c.id)}
          <div class="item" id={`tft-${c.id}`}>
            <TftCompRow comp={c} {base} open={openId === c.id} floor={data.rankFloor} ontoggle={() => toggle(c.id)} />
            {#if openId === c.id}<TftDetail comp={c} {data} {patch} {tier} />{/if}
          </div>
        {:else}
          <div class="empty tight"><h3>{t('tft.noMatch')}</h3><p>{favOnly ? t('tft.noFav') : t('tft.noMatchHint')}</p></div>
        {/each}
        {#if smallHidden > 0 || hiddenHere > 0}
          <p class="foot">
            {#if smallHidden > 0}<span>{t('tft.smallHidden', smallHidden, num(data.rankFloor))}</span>{/if}
            {#if hiddenHere > 0}<button class="lnk" onclick={restoreHidden}>{t('tft.hiddenN', hiddenHere)}</button>{/if}
          </p>
        {/if}
      </div>
    {/if}
    <TftLegal />
  </div>
</div>

<style>
  .page {
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .pinwrap:not(:empty) {
    padding: 0 20px 8px;
  }
  .head {
    padding: 14px 20px 10px;
  }
  .title {
    display: grid;
    gap: 3px;
  }
  .label {
    font-family: var(--font-score);
    font-size: 11.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--you);
  }
  h2 {
    font-size: 20px;
    margin-bottom: 2px;
  }
  .bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 8px 20px 10px;
    border-bottom: 1px solid var(--seam);
  }
  .ctl {
    flex: none;
  }
  .w-patch {
    width: 150px;
  }
  .w-bracket {
    width: 192px;
  }
  .w-sort {
    width: 156px;
  }
  .basis {
    max-width: 24ch;
    color: var(--text-3);
    font-size: 12px;
    line-height: 1.3;
  }
  .search {
    position: relative;
    flex: 1;
    min-width: 120px;
    max-width: 280px;
    display: flex;
    align-items: center;
    color: var(--text-3);
  }
  .search :global(svg) {
    position: absolute;
    left: 9px;
    pointer-events: none;
  }
  .search .field {
    width: 100%;
    padding-left: 30px;
  }
  .tg {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: 4px;
  }
  .tgl {
    font-size: 12.5px;
    color: var(--text-2);
    font-weight: 600;
    white-space: nowrap;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 14px 24px 20px;
  }
  .cols-wrap {
    position: sticky;
    top: 0;
    z-index: 3;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 70px;
    column-gap: 4px;
    padding-top: 8px;
    background: var(--bg);
  }
  .cols {
    display: grid;
    grid-template-columns: 30px 120px minmax(0, 1fr) 70px 52px 46px 50px 58px;
    column-gap: 6px;
    padding: 0 0 6px 12px;
    font: 600 11px var(--font-score);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-3);
  }
  .cols .l {
    grid-column: 2;
  }
  .h {
    text-align: center;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-transform: inherit;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .h:hover {
    color: var(--text);
  }
  .h.on {
    color: var(--you);
  }
  .list {
    display: grid;
    gap: 4px;
  }
  .item {
    border-radius: var(--r-lg);
    scroll-margin: 40px 0;
  }
  .wait {
    display: grid;
    gap: 6px;
    padding-top: 12px;
  }
  .empty .err {
    max-width: 70ch;
    font-size: 12px;
    word-break: break-word;
  }
  .empty.tight {
    padding: 36px 24px;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    padding: 8px 4px 0;
    color: var(--text-3);
    font-size: 12.5px;
  }
  .lnk {
    color: var(--you);
    font-weight: 600;
  }
  .lnk:hover {
    text-decoration: underline;
  }
</style>
