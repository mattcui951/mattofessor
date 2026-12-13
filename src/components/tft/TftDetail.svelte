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
  import type { TftBracket, TftComp, TftTierData } from '../../lib/tft';
  import { sectionOn } from '../../lib/tft.svelte';
  import { content } from '../../lib/content.svelte';
  import { go } from '../../lib/state.svelte';
  import { boardFromComp, encodeBoard } from '../../lib/tft-tools';

  let { comp, data, patch, tier }: { comp: TftComp; data: TftTierData; patch: string; tier: TftBracket } = $props();

  const hasGuide = $derived(Boolean(content.data.tftGuides?.[comp.id]));
  const tabs = $derived(
    [
      ...(hasGuide ? [{ value: 'guide', label: t('tft.tabGuide'), flag: 'guides' }] : []),
      { value: 'boards', label: t('tft.tabBoards'), flag: 'boards' },
      { value: 'position', label: t('tft.tabPosition'), flag: 'positions' },
      { value: 'units', label: t('tft.tabUnits'), flag: 'units' },
      { value: 'traits', label: t('tft.tabTraits'), flag: 'traits' },
      { value: 'augments', label: t('tft.tabAugments'), flag: 'augments' },
    ...(hasGuide ? [] : [{ value: 'guide', label: t('tft.tabGuide'), flag: 'guides' }]),
    ].filter((x) => sectionOn(x.flag)),
  );
  const openBuilder = () => go({ name: 'tftBuilder', code: encodeBoard(boardFromComp(comp, data.set)) });
  type Tab = NonNullable<typeof last>;
  const tab = $derived((tabs.some((x) => x.value === last) ? last : tabs[0]?.value) as Tab);
</script>

<div class="detail">
  <div class="top">
    <Segmented label={t('tft.tabs')} value={tab} options={tabs.map(({ value, label }) => ({ value: value as Tab, label }))} onchange={(v) => (last = v)} />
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
  .top :global(.seg) {
    flex: none;
  }
  .body {
    min-width: 0;
  }
</style>
