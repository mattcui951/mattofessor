<script lang="ts">
  /** Where the numbers come from and how old they are, the stale warning, and the coverage caveat. */
  import Icon from '../Icon.svelte';
  import { ago, day, num } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { isStale, ratePct, type TftTierData } from '../../lib/tft';

  let { data, stale, onrefresh }: { data: TftTierData; stale: boolean; onrefresh: () => void } = $props();
  const old = $derived(isStale(data.fetchedAt, stale));
  const fetched = $derived(Date.parse(data.fetchedAt));
</script>

<div class="fresh" class:old role={old ? 'status' : undefined}>
  <p class="line">
    {#if old}<Icon name="warn" size={15} />{/if}
    <span>{t('tft.fresh', day(data.statDate), Number.isFinite(fetched) ? ago(fetched) : '?')}</span>
    {#if old}
      <b>{stale ? t('tft.staleSaved') : t('tft.staleOld')}</b>
      <button class="btn sm" onclick={onrefresh}><Icon name="refresh" size={14} />{t('tft.refresh')}</button>
    {/if}
  </p>
  <p class="cav">{t('tft.coverage', ratePct(data.covered).replace(/\.0$/, ''), num(data.boards))}</p>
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
    max-width: 96ch;
    line-height: 1.45;
  }
</style>
