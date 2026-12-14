<script lang="ts">
  /** Where the numbers come from and how old they are, the stale warning, and the coverage caveat. */
  import Icon from '../Icon.svelte';
  import { ago, day, num } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { isRiotRegion, isStale, ratePct } from '../../lib/tft';
  import { currentRegion, regionLabel, sourceOf } from '../../lib/tft.svelte';

  /** A tier file, a statistics file or a history file: `statDate` and `covered` are the ones with a coverage caveat. */
  let {
    data,
    stale,
    onrefresh,
    through,
  }: {
    data: { fetchedAt: string; statDate?: string; covered?: number; boards?: number | null; source?: string; patch?: string };
    stale: boolean;
    onrefresh: () => void;
    /** Last day of a history file (it has no statDate). */
    through?: string;
  } = $props();
  const old = $derived(isStale(data.fetchedAt, stale));
  const fetched = $derived(Date.parse(data.fetchedAt));
  const ago_ = $derived(Number.isFinite(fetched) ? ago(fetched) : '?');
  /** Riot's numbers: the region and its exact matches and boards, not Tencent's estimate. */
  const riot = $derived(data.source === 'riot' || isRiotRegion(currentRegion()));
  const region = $derived(regionLabel(currentRegion()));
  const matches = $derived(data.patch ? sourceOf(data.patch, currentRegion())?.matches : undefined);
</script>

<div class="fresh" class:old role={old ? 'status' : undefined}>
  <p class="line">
    {#if old}<Icon name="warn" size={15} />{/if}
    {#if riot}
      <span>{data.statDate ? t('tft.freshRiot', region, day(data.statDate), ago_) : through ? t('tft.freshHistoryRiot', region, day(through), ago_) : t('tft.freshFetchedRiot', region, ago_)}</span>
    {:else}
      <span>{data.statDate ? t('tft.fresh', day(data.statDate), ago_) : through ? t('tft.freshHistory', day(through), ago_) : t('tft.freshFetched', ago_)}</span>
    {/if}
    {#if old}
      <b>{stale ? t('tft.staleSaved') : t('tft.staleOld')}</b>
      <button class="btn sm" onclick={onrefresh}><Icon name="refresh" size={14} />{t('tft.refresh')}</button>
    {/if}
  </p>
  {#if riot}
    {#if data.boards != null}<p class="cav">{matches != null ? t('tft.riotSample', num(matches), num(data.boards)) : t('tft.riotSampleBoards', num(data.boards))}</p>{/if}
  {:else if data.covered != null && data.boards != null}<p class="cav">{t('tft.coverage', ratePct(data.covered).replace(/\.0$/, ''), num(data.boards))}</p>{/if}
</div>

<style>
  .fresh {
    display: grid;
    gap: 3px;
    color: var(--text-3);
    font-size: 12.5px;
  }
  .line {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    color: var(--text-2);
  }
  .old .line {
    color: var(--warn);
  }
  .old b {
    font-weight: 600;
  }
  .cav {
    max-width: 114ch;
    text-wrap: pretty;
    line-height: 1.45;
  }
</style>
