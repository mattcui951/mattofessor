<script lang="ts" module>
  // The tab last used, kept while the app runs (another comp opens on the same tab).
  let last = $state<'guide' | 'boards' | 'position' | 'units' | 'traits' | 'augments' | null>(null);
</script>

<script lang="ts">
  /** A comp's detail, under its row: five tabs. A tab whose kill switch is off in the index is not shown. */
  import AugmentsTab from './AugmentsTab.svelte';
  import GuideTab from './GuideTab.svelte';
  import BoardsTab from './BoardsTab.svelte';
  import PositionTab from './PositionTab.svelte';
  import TraitsStatsTab from './TraitsStatsTab.svelte';
  import UnitsItemsTab from './UnitsItemsTab.svelte';
  import Icon from '../Icon.svelte';
  import Segmented from '../Segmented.svelte';
  import { num } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { isRiotRegion, type TftBracket, type TftComp, type TftTierData } from '../../lib/tft';
  import { costOf, currentRegion, loadSet, nameOf, sectionOn, setState, tft } from '../../lib/tft.svelte';
  import { i18n } from '../../lib/i18n.svelte';
  import { pinFromComp } from '../../lib/tft-pin';
  import { loadPin, pinned, setPin } from '../../lib/tft-pin.svelte';
  import { errorText, toast } from '../../lib/state.svelte';
  import { content } from '../../lib/content.svelte';
  import { go } from '../../lib/state.svelte';
  import { boardFromComp, encodeBoard } from '../../lib/tft-tools';

  let { comp, data, patch, tier }: { comp: TftComp; data: TftTierData; patch: string; tier: TftBracket } = $props();

  const hasGuide = $derived(Boolean(content.data.tftGuides?.[comp.id]));
  const tabs = $derived(
    [
      ...(hasGuide ? [{ value: 'guide', label: t('tft.tabGuide'), flag: 'guides' }] : []),
      { value: 'boards', label: t('tft.tabBoards'), flag: 'boards' },
      // Riot's match data has no hex positions: the tab is not offered for a Riot region.
      ...(isRiotRegion(currentRegion()) ? [] : [{ value: 'position', label: t('tft.tabPosition'), flag: 'positions' }]),
      { value: 'units', label: t('tft.tabUnits'), flag: 'units' },
      { value: 'traits', label: t('tft.tabTraits'), flag: 'traits' },
      { value: 'augments', label: t('tft.tabAugments'), flag: 'augments' },
    ...(hasGuide ? [] : [{ value: 'guide', label: t('tft.tabGuide'), flag: 'guides' }]),
    ].filter((x) => sectionOn(x.flag)),
  );
  loadPin();
  const isPinned = $derived(pinned.pin?.compId === comp.id && pinned.pin.patch === patch && pinned.pin.region === currentRegion() && pinned.pin.tier === tier);
  let pinning = $state(false);
  /** Freezes this comp as it shows now (a static reference for the next games); one comp at a time. */
  async function pin() {
    pinning = true;
    try {
      await loadSet(patch);
      const ddVersion = tft.index?.patches.find((x) => x.patch === patch)?.ddVersion ?? data.ddVersion;
      const snap = pinFromComp({ comp, patch, region: currentRegion(), tier, ddVersion, lang: i18n.lang, nameOf, costOf, text: (k) => t(k), guide: content.data.tftGuides?.[comp.id], set: setState(patch)?.data });
      await setPin(snap);
      toast(t('tft.pin.done', snap.name), 'good');
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      pinning = false;
    }
  }
  async function unpin() {
    try {
      await setPin(null);
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
  const openBuilder = () => go({ name: 'tftBuilder', code: encodeBoard(boardFromComp(comp, data.set)) });
  type Tab = NonNullable<typeof last>;
  const tab = $derived((tabs.some((x) => x.value === last) ? last : tabs[0]?.value) as Tab);
</script>

<div class="detail">
  <div class="top">
    <Segmented label={t('tft.tabs')} value={tab} options={tabs.map(({ value, label }) => ({ value: value as Tab, label }))} onchange={(v) => (last = v)} />
    {#if isPinned}
      <span class="pinned"><Icon name="pin" size={14} />{t('tft.pin.pinned')}</span>
      <button class="btn sm ghost" onclick={unpin}>{t('tft.pin.unpin')}</button>
    {:else}
      <button class="btn sm" disabled={pinning} onclick={pin} title={t('tft.pin.tip')}><Icon name="pin" size={14} />{t('tft.pin.pin')}</button>
    {/if}
    {#if sectionOn('builder')}<button class="btn sm" onclick={openBuilder} title={t('tft.openBuilderTip')}><Icon name="hexes" size={14} />{t('tft.openBuilder')}</button>{/if}
    <span class="tft-note">{t('tft.detailN', num(comp.boards), t(`tft.tier.${tier}`))}</span>
  </div>
  <div class="body">
    {#if tab === 'guide'}<GuideTab {comp} {data} {patch} />
    {:else if tab === 'boards'}<BoardsTab {comp} />
    {:else if tab === 'position'}<PositionTab {comp} />
    {:else if tab === 'units'}<UnitsItemsTab {comp} floor={data.floors} />
    {:else if tab === 'traits'}<TraitsStatsTab {comp} {patch} {tier} />
    {:else if tab === 'augments'}<AugmentsTab {comp} floor={data.floors.option} />
    {/if}
  </div>
</div>

<style>
  .detail {
    padding: 10px 14px 14px;
    background: var(--panel-2);
    border-radius: 0 0 var(--r-lg) var(--r-lg);
    border-top: 1px solid var(--seam);
    cursor: default;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 8px;
  }
  .pinned {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--you);
    font: 600 12.5px var(--font-ui);
  }
  .top :global(.seg) {
    flex: none;
  }
  .body {
    min-width: 0;
  }
</style>
