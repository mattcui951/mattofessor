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
  import TftPinBar from '../components/tft/TftPinBar.svelte';
  import TftShell from '../components/tft/TftShell.svelte';
  import { loadPin, pinned } from '../lib/tft-pin.svelte';
  import { content } from '../lib/content.svelte';
  import { pickText } from '../lib/tft-guide';
  import { num } from '../lib/format';
  import { i18n, t } from '../lib/i18n.svelte';
  import { toast } from '../lib/state.svelte';
  import { baseline, isRiotRegion, searchComps, sortComps, TFT_SORTS, TFT_TIERS, type TftBracket } from '../lib/tft';
  import { marks, nameOf, regionsOffered, setRegion, toggleMark } from '../lib/tft.svelte';
  import { tftPage } from '../lib/tft-page.svelte';
  import { tick } from 'svelte';

  let { patch: routePatch, tier: routeTier, comp: openId }: { patch?: string; tier?: TftBracket; comp?: string } = $props();

  loadPin();
  const page = tftPage('tftComps', () => ({ patch: routePatch, tier: routeTier }), { tier: true });
  const patch = $derived(page.patch);
  const tier = $derived(page.tier);
  const data = $derived(page.tierData?.data);
  const base = $derived(data ? (data.baselinePlace ?? baseline(data.comps)) : 4.5);
  const emptyHint = $derived(t(isRiotRegion(page.region) ? 'tft.emptyRiotHint' : 'tft.emptyBracketHint'));

  $effect(() => {
    if (patch) page.sync({ name: 'tftComps', patch, tier, comp: openId });
  });

  function toggle(id: string) {
    page.pick({ name: 'tftComps', patch, tier, comp: openId === id ? undefined : id });
  }

  function openPinned() {
    const pin = pinned.pin;
    if (!pin) return;
    const bracket = TFT_TIERS.find((b) => b === pin.tier);
    if (!bracket || !page.patches.includes(pin.patch) || !regionsOffered().includes(pin.region)) {
      toast(t('tft.lGone', pin.name), 'info');
      return;
    }
    setRegion(pin.region);
    query = '';
    if (!marks.fav.includes(pin.compId)) favOnly = false;
    if (marks.hidden.includes(pin.compId)) toggleMark('hidden', pin.compId);
    page.pick({ name: 'tftComps', patch: pin.patch, tier: bracket, comp: pin.compId });
    if (openId === pin.compId) scrollToComp(pin.compId);
  }

  async function scrollToComp(id: string) {
    await tick();
    document.getElementById(`tft-${id}`)?.scrollIntoView({ block: 'start' });
  }
  $effect(() => {
    if (openId && data) scrollToComp(openId);
  });

  const hiddenHere = $derived((data?.comps ?? []).filter((c) => marks.hidden.includes(c.id)).length);
  const rows = $derived.by(() => {
    if (!data) return [];
    // `nameOf` reads the loaded names, so the list searches in the UI language once they arrive.
    let list = data.comps.filter((c) => !marks.hidden.includes(c.id) && (showSmall || c.ranked || c.id === openId));
    if (favOnly) list = list.filter((c) => marks.fav.includes(c.id));
    const guideName = (id: string) => pickText(content.data.tftGuides?.[id]?.name, i18n.lang);
    return sortComps(searchComps(list, query, nameOf, guideName), sort);
  });
  const smallHidden = $derived(!showSmall && data ? data.comps.filter((c) => !c.ranked && c.id !== openId && !marks.hidden.includes(c.id)).length : 0);

  const sortLabel = (s: TftSort) => t(`tft.sort.${s}`);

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

<TftShell {page} title={t('tft.title')} fs={page.tierData} set={data?.set}
  errorTitle={t('tft.bracketError')} empty={!data?.comps.length}
  emptyTitle={t('tft.emptyBracket')} {emptyHint} missingTitle={t('tft.emptyBracket')} missingHint={emptyHint}
  onpatch={(p) => page.pick({ name: 'tftComps', patch: p, tier })}
  ontier={(b) => page.pick({ name: 'tftComps', patch, tier: b })}>
  {#snippet beforeBar()}<div class="pinwrap"><TftPinBar onopen={openPinned} /></div>{/snippet}
  {#snippet bar()}
    <div class="w-sort"><Select label={t('tft.sortBy')} value={sort} options={TFT_SORTS.map((s) => ({ value: s, label: t('tft.sortLabel', sortLabel(s)) }))} onchange={(s) => (sort = s)} /></div>
    <label class="search">
      <Icon name="search" size={15} />
      <input class="field" bind:value={query} placeholder={t('tft.search')} aria-label={t('tft.search')} spellcheck="false" autocomplete="off" />
    </label>
    <button class="icon-btn" class:on={favOnly} aria-pressed={favOnly} title={t('tft.favOnly')} aria-label={t('tft.favOnly')} onclick={() => (favOnly = !favOnly)}><Icon name={favOnly ? 'star-on' : 'star'} size={17} /></button>
    <span class="tg"><Toggle label={t('tft.showSmall')} checked={showSmall} onchange={(v) => (showSmall = v)} /><span class="tgl" title={t('tft.showSmallTip')}>{t('tft.showSmall')}</span></span>
  {/snippet}
  {#snippet children(data)}
    <div class="comps">
      <div class="cols-wrap">
        <div class="cols">
          <span></span><span class="l">{t('tft.comp')}</span><span class="lineup">{t('tft.tabUnits')}</span>
          {#each SORT_COLS as c (c.s)}
            <button class="h" class:on={sort === c.s} title={c.s === 'top1' ? t('tft.winTip2') : t('tft.sortBy2', t(c.key))} aria-pressed={sort === c.s} onclick={() => (sort = c.s)}>{t(c.key)}</button>
          {/each}
        </div>
        <span></span>
      </div>
      <div class="list">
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
    </div>
  {/snippet}
</TftShell>

<style>
  .pinwrap:not(:empty) {
    padding: 0 20px 8px;
  }
  .comps {
    --cols: 30px 120px minmax(0, 1fr) 70px 52px 52px 50px 58px;
    container-type: inline-size;
  }
  .lineup {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @container (width < 790px) {
    .lineup {
      visibility: hidden;
    }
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
    grid-template-columns: var(--cols);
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
