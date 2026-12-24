<script lang="ts">
  /**
   * The Item Assistant: pick the components and completed items you hold and the unit's best items and
   * builds below narrow to what fits and re-rank (a held item first, then what you can craft now, then
   * what one more component finishes). Components resolve through the set's recipes.
   */
  import Select from '../Select.svelte';
  import TftIcon from './TftIcon.svelte';
  import Icon from '../Icon.svelte';
  import { t } from '../../lib/i18n.svelte';
  import type { TftSet } from '../../lib/tft';
  import { label, nameOf } from '../../lib/tft.svelte';
  import { assistant, clearHeld, drop, hold, MAX_HELD } from '../../lib/tft-page.svelte';
  import { completedOf, componentsOf } from '../../lib/tft-stats';

  /** `fallback`: the unit's own items, offered as completed items when the set file is not there. */
  let { set, fallback = [] }: { set: TftSet | undefined; fallback?: string[] } = $props();

  const comps = $derived(componentsOf(set));
  const completed = $derived(set ? completedOf(set, nameOf) : [...new Set(fallback)].sort((a, b) => label('item', a).localeCompare(label('item', b))));
  const count = (id: string) => assistant.held.filter((x) => x === id).length;
  const full = $derived(assistant.held.length >= MAX_HELD);
</script>

<section class="ia" aria-label={t('tft.assistant')}>
  <div class="top">
    <h4 class="tft-h">{t('tft.assistant')}<small>{t('tft.assistantNote')}</small></h4>
    {#if assistant.held.length}<button class="btn sm" onclick={clearHeld}><Icon name="close" size={13} />{t('tft.assistantClear')}</button>{/if}
  </div>
  <div class="row">
    <span class="lab">{t('tft.assistantComponents')}</span>
    <span class="pick">
      {#each comps as c (c)}
        <button class="comp" class:on={count(c) > 0} disabled={full} title={t('tft.assistantAdd', label('item', c))} aria-label={t('tft.assistantAdd', label('item', c))} onclick={() => hold(c)}>
          <TftIcon kind="item" id={c} size={28} title="" />
          {#if count(c)}<b class="cnt num">{count(c)}</b>{/if}
        </button>
      {:else}
        <span class="tft-note">{t('tft.assistantNoSet')}</span>
      {/each}
    </span>
  </div>
  <div class="row">
    <span class="lab">{t('tft.assistantCompleted')}</span>
    <span class="sel"><Select label={t('tft.assistantCompleted')} value="" options={[{ value: '', label: t('tft.assistantPick') }, ...completed.map((c) => ({ value: c, label: label('item', c) }))]} onchange={(v) => v && hold(v)} disabled={full} /></span>
  </div>
  <div class="row">
    <span class="lab">{t('tft.assistantHolding')}</span>
    <span class="held" aria-live="polite">
      {#each assistant.held as h, i (i + h)}
        <button class="chip" title={t('tft.assistantRemove', label('item', h))} aria-label={t('tft.assistantRemove', label('item', h))} onclick={() => drop(h)}>
          <TftIcon kind="item" id={h} size={20} title="" />{label('item', h)}<Icon name="close" size={11} />
        </button>
      {:else}
        <span class="tft-note">{t('tft.assistantNone')}</span>
      {/each}
    </span>
  </div>
</section>

<style>
  .ia {
    display: grid;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--r-lg);
    background: var(--bg-sunk);
    box-shadow: inset 0 0 0 1px var(--seam);
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .top .tft-h {
    margin: 0;
  }
  .row {
    display: grid;
    grid-template-columns: 96px minmax(0, 1fr);
    align-items: center;
    gap: 10px;
  }
  .lab {
    font: 600 12px var(--font-ui);
    color: var(--text-3);
  }
  .pick,
  .held {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    min-width: 0;
  }
  .comp {
    position: relative;
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    border-radius: var(--r-md);
    background: var(--panel);
    box-shadow: inset 0 0 0 1px var(--seam);
    transition: background 120ms, box-shadow 120ms;
  }
  .comp:hover:not(:disabled) {
    background: var(--panel-3);
  }
  .comp.on {
    box-shadow: inset 0 0 0 1.5px var(--you);
  }
  .comp:disabled {
    opacity: 0.5;
  }
  .cnt {
    position: absolute;
    right: -4px;
    top: -5px;
    min-width: 15px;
    height: 15px;
    padding: 0 3px;
    border-radius: 8px;
    background: var(--you);
    color: var(--bg);
    font-size: 10.5px;
    line-height: 15px;
    text-align: center;
  }
  .sel {
    width: min(280px, 100%);
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 8px 0 4px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--you) 14%, var(--panel-3));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--you) 55%, transparent);
    font: 600 12.5px var(--font-ui);
  }
  .chip:hover {
    background: color-mix(in oklab, var(--death) 16%, var(--panel-3));
  }
</style>
