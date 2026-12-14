<script lang="ts">
  /**
   * A unit in a cost-coloured frame (1 to 5 cost), with its star mark above and the items it
   * usually holds below. The hover title carries whatever `title` adds (sample size).
   */
  import TftIcon from './TftIcon.svelte';
  import { COST_COLOR } from '../../lib/tft';
  import { tip } from '../../lib/hover.svelte';
  import { t } from '../../lib/i18n.svelte';
  import { costOf, label } from '../../lib/tft.svelte';
  import { hasTip, refTip } from '../../lib/tft-tip.svelte';

  let { id, size = 30, stars = 0, items = [], suggested = false, title = '', core = true, bare = false }: { id: string; size?: number; stars?: number; items?: string[]; suggested?: boolean; title?: string; core?: boolean; bare?: boolean } = $props();
  const color = $derived(COST_COLOR[costOf(id)] ?? 'var(--seam-strong)');
  const itemNote = $derived(suggested ? t('tft.commonItems', label('unit', id)) : undefined);
</script>

<span class="u" class:flex={!core} style="--c:{color};--s:{size}px">
  {#if !bare}<span class="stars" aria-hidden="true">{stars > 1 ? '★'.repeat(stars) : ''}</span>{/if}
  <span class="frame" use:tip={() => refTip('unit', id, { note: title || undefined })}>
    <TftIcon kind="unit" {id} {size} title={hasTip('unit', id) ? '' : [label('unit', id), title].filter(Boolean).join(' - ')} tip={false} />
  </span>
  {#if !bare}
    <span class="items">
      {#each items as it, i (i)}
        <TftIcon kind="item" id={it} size={Math.max(11, Math.round(size * 0.42))} title={itemNote && !hasTip('item', it) ? `${label('item', it)} · ${itemNote}` : itemNote} />
      {/each}
    </span>
  {/if}
</span>

<style>
  .u {
    --frame-size: var(--tft-portrait-size, var(--s));
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    flex: none;
    width: max-content;
    min-width: var(--frame-size);
  }
  .stars {
    height: 9px;
    font-size: 8px;
    line-height: 9px;
    letter-spacing: -1px;
    color: var(--rar-gold);
    white-space: nowrap;
  }
  .frame {
    --game-icon-size: var(--frame-size);
    display: block;
    width: var(--frame-size);
    height: var(--frame-size);
    border-radius: 5px;
    overflow: hidden;
    box-shadow: 0 0 0 2px var(--c);
  }
  .flex .frame {
    opacity: 0.62;
    box-shadow: 0 0 0 2px color-mix(in oklab, var(--c) 45%, transparent);
  }
  .items {
    --game-icon-size: var(--tft-item-size);
    display: flex;
    justify-content: center;
    gap: var(--tft-item-gap, 1px);
    min-height: 12px;
    margin-top: 2px;
  }
</style>
