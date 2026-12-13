<script lang="ts">
  /** An item's stats and effect text from the reference file (and, with `recipe`, its two parts). */
  import RichText from '../../RichText.svelte';
  import TftIcon from '../TftIcon.svelte';
  import { t } from '../../../lib/i18n.svelte';
  import { label, refData } from '../../../lib/tft.svelte';
  import { itemStatPieces, refItem } from '../../../lib/tft-ref';
  import RefNote from './RefNote.svelte';

  let { id, recipe = false, note = false }: { id: string; recipe?: boolean; note?: boolean } = $props();
  const it = $derived(refItem(refData(), id));
  const pieces = $derived(itemStatPieces(it?.stats));
  const parts = $derived(it?.recipe?.length === 2 ? it.recipe : null);
</script>

{#if it}
  <div class="rib">
    {#if recipe && parts}
      <div class="rc" aria-label={t('tft.recipe')}>
        <TftIcon kind="item" id={parts[0]} size={22} /><span>+</span><TftIcon kind="item" id={parts[1]} size={22} />
        <em>{label('item', parts[0])} + {label('item', parts[1])}</em>
      </div>
    {/if}
    {#if pieces.length}
      <div class="stats">
        {#each pieces as p (p.key)}<span class="sp" title={t(`tft.stat.${p.key}`)}><b class="num">{p.value}</b> {t(`tft.statAbbr.${p.key}`)}</span>{/each}
      </div>
    {/if}
    {#if it.text}<RichText text={it.text} />{/if}
    {#if note}<RefNote kind="item" texts={[it.text]} />{/if}
  </div>
{/if}

<style>
  .rib {
    display: grid;
    gap: 7px;
  }
  .rc {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--text-3);
    font-weight: 700;
  }
  .rc em {
    margin-left: 4px;
    font: 500 12px var(--font-ui);
    color: var(--text-2);
  }
  .stats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 6px;
  }
  .sp {
    padding: 1px 7px;
    border-radius: var(--r-md);
    background: var(--panel-3);
    color: var(--text-2);
    font-size: 12px;
  }
  .sp b {
    color: var(--text);
  }
</style>
