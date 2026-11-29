<script lang="ts">
  /**
   * A champion's hand-written Hextech ARAM builds as a card (Builds page, Live page): a tab per
   * set when there are several (the first recommended), then its starters, boots, the items in
   * buying order with each step's other choices under it, and the situational items.
   */
  import ItemIcon from './ItemIcon.svelte';
  import { dd, itemName } from '../lib/dd.svelte';
  import { t } from '../lib/i18n.svelte';
  import { setName, setsOf } from '../lib/buildSets';
  import type { MayhemBuild } from '../lib/types';

  let { build }: { build: MayhemBuild } = $props();

  const sets = $derived(setsOf(build, (id) => Boolean(dd.data?.items[String(id)]?.boots)));
  let cur = $state(0);
  const set = $derived(sets[Math.min(cur, sets.length - 1)]);
</script>

<section class="card">
  <div class="head">
    <div class="label">{t('mayhem.title')}</div>
    {#if sets.length === 1 && set.name}<span class="named">{setName(set.name, t, '')}</span>{/if}
    {#if build.updated}<span class="dim">{t('mayhem.updated', build.updated)}</span>{/if}
  </div>
  {#if sets.length > 1}
    <div class="sets" role="tablist" aria-label={t('mayhem.sets')}>
      {#each sets as s, i (i)}
        <button class="set" class:on={i === cur} role="tab" aria-selected={i === cur} onclick={() => (cur = i)}>
          {#if i === 0}<span class="star" title={t('mayhem.firstSet')}>★</span>{/if}{setName(s.name, t, t('mayhem.untitled'))}
        </button>
      {/each}
    </div>
  {/if}
  {#if set.starters.length || set.boots.length}
    <div class="pair">
      {#if set.starters.length}
        <div>
          <div class="sub">{t('mayhem.starters')}</div>
          <div class="row">{#each set.starters as id, i (i)}<ItemIcon {id} size={36} />{/each}</div>
        </div>
      {/if}
      {#if set.boots.length}
        <div>
          <div class="sub">{t('builds.boots')}</div>
          <div class="row">
            {#each set.boots as id, i (i)}
              {#if i}<span class="or">{t('mayhem.or')}</span>{/if}<ItemIcon {id} size={i ? 28 : 36} />
            {/each}
          </div>
        </div>
      {/if}
    </div>
  {/if}
  {#if set.items.length}
    <div class="sub">{t('mayhem.order')}</div>
    <div class="order">
      {#each set.items as slot, i (i)}
        <div class="it">
          <span class="step num">{i + 1}</span>
          <ItemIcon id={slot[0]} size={44} />
          <span class="iname">{itemName(slot[0])}</span>
          {#if slot.length > 1}
            <span class="alts">
              <span class="or">{t('mayhem.or')}</span>
              {#each slot.slice(1) as id, j (j)}<span title={itemName(id)}><ItemIcon {id} size={24} /></span>{/each}
            </span>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
  {#if set.situational.length}
    <div class="sub">{t('mayhem.situational')}</div>
    <div class="row">
      {#each set.situational as id, i (i)}<span class="opt"><ItemIcon {id} size={30} /><span>{itemName(id)}</span></span>{/each}
    </div>
  {/if}
  {#if set.note.trim()}<p class="note">{set.note}</p>{/if}
</section>

<style>
  .card {
    background: var(--panel);
    border: 1px solid var(--seam);
    border-radius: var(--r-lg);
    padding: 14px 16px;
    display: grid;
    gap: 8px;
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }
  .label {
    font-family: var(--font-score);
    font-size: 11.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--you);
  }
  .named {
    font-size: 13px;
    font-weight: 600;
  }
  .sets {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .set {
    padding: 4px 12px;
    border-radius: var(--r-md);
    font-size: 13px;
    font-weight: 600;
    color: var(--text-2);
    background: var(--panel-2);
  }
  .set:hover {
    color: var(--text);
  }
  .set.on {
    color: var(--you);
    background: color-mix(in oklab, var(--you) 14%, var(--panel-2));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--you) 55%, transparent);
  }
  .star {
    margin-right: 4px;
    color: var(--you);
  }
  .pair {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 36px;
  }
  .sub {
    margin: 4px 0 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-3);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .or {
    font-size: 11px;
    font-weight: 700;
    color: var(--text-3);
  }
  .order {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
    gap: 8px;
  }
  .it {
    position: relative;
    display: grid;
    justify-items: center;
    align-content: start;
    gap: 4px;
    padding: 10px 6px 8px;
    border-radius: var(--r-md);
    background: var(--panel-2);
    text-align: center;
    font-size: 12px;
  }
  .step {
    position: absolute;
    top: 4px;
    left: 6px;
    font-size: 11px;
    color: var(--text-3);
  }
  .iname {
    line-height: 1.25;
  }
  /* A step's other choices, under its pick. */
  .alts {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 4px;
    margin-top: 2px;
    padding-top: 6px;
    border-top: 1px solid var(--seam);
    width: 100%;
  }
  .opt {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 10px 2px 2px;
    border-radius: var(--r-md);
    background: var(--panel-2);
    font-size: 12.5px;
  }
  .note {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--text-2);
    white-space: pre-wrap;
  }
  .dim {
    color: var(--text-3);
    font-size: 12px;
  }
</style>
