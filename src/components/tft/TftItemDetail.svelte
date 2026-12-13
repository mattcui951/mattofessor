<script lang="ts">
  /** An item's detail under its row: the recipe, who holds it best, and the comps that build it. For a component, what it builds into. */
  import TftIcon from './TftIcon.svelte';
  import RefItemBlock from './ref/RefItemBlock.svelte';
  import TftUnit from './TftUnit.svelte';
  import { compact, dec, num } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { compName, isRiotRegion, ratePct, type TftBracket, type TftItemStat } from '../../lib/tft';
  import { go } from '../../lib/state.svelte';
  import { currentRegion, kindLabel, label, nameOf, setState, tierState } from '../../lib/tft.svelte';
  import { hasTip } from '../../lib/tft-tip.svelte';
  import { buildsInto, compsWithItem, recipeOf } from '../../lib/tft-stats';

  /** `exact`: the file's play rate is a share of boards and its boards are counts (Riot), not estimates (Tencent). */
  let { item, patch, tier, exact = false }: { item: TftItemStat; patch: string; tier: TftBracket; exact?: boolean } = $props();
  const region = $derived(currentRegion());
  const set = $derived(setState(patch)?.data);
  const recipe = $derived(recipeOf(set, item.item));
  const into = $derived(item.kind === 'component' ? buildsInto(set, item.item) : []);
  const comps = $derived.by(() => {
    const s = tierState(patch, region, tier);
    return s?.data ? compsWithItem(s.data.comps, item.item).slice(0, 8) : null;
  });
  const holders = $derived([...item.holders].sort((a, b) => b.share - a.share));
</script>

<div class="sdetail">
  <div class="head">
    <TftIcon kind="item" id={item.item} size={44} title="" />
    <div class="nm">
      <b>{label('item', item.item)}</b>
      <span class="kind">{kindLabel(item.kind)}</span>
    </div>
    {#if recipe}
      <span class="rec" aria-label={t('tft.recipe')}>
        <span class="lab">{t('tft.recipe')}</span>
        <TftIcon kind="item" id={recipe[0]} size={28} /><span class="op">+</span><TftIcon kind="item" id={recipe[1]} size={28} />
        <span class="names">{label('item', recipe[0])} + {label('item', recipe[1])}</span>
      </span>
    {:else if into.length}
      <span class="rec">
        <span class="lab">{t('tft.buildsIntoLabel')}</span>
        {#each into as c (c)}<TftIcon kind="item" id={c} size={26} />{/each}
      </span>
    {/if}
  </div>

  {#if hasTip('item', item.item)}
    <section class="tft-sect">
      <h4 class="tft-h">{t('tft.ref.whatItDoes')}</h4>
      <RefItemBlock id={item.item} note />
    </section>
  {/if}

  <div class="dgrid">
    <section class="tft-sect">
      <h4 class="tft-h">{t('tft.bestHolders')}<small>{t('tft.holdersNote')}</small></h4>
      {#if holders.length}
        <table class="tt">
          <thead><tr><th>{t('tft.unit')}</th><th>{t('tft.shareOfItem')}</th><th>{t('tft.avgPlace')}</th><th>n</th></tr></thead>
          <tbody>
            {#each holders as h (h.unit)}
              <tr>
                <td class="who"><TftUnit id={h.unit} size={26} title="" bare />{label('unit', h.unit)}</td>
                <td>{ratePct(h.share)}%</td>
                <td>{dec(h.avgPlace, 2)}</td>
                <td title={t('tft.boardsTip', num(h.n))}>{compact(h.n)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <div class="tft-empty"><b>{t('tft.noHolders')}</b></div>
      {/if}
    </section>

    <section class="tft-sect">
      <h4 class="tft-h">{t('tft.itemComps')}<small>{t('tft.itemCompsNote')}</small></h4>
      {#if comps === null}
        <p class="tft-note">{t('common.loading')}</p>
      {:else if comps.length}
        <table class="tt">
          <thead><tr><th>{t('tft.comp')}</th><th>{t('tft.avgPlaceItem')}</th><th>n</th></tr></thead>
          <tbody>
            {#each comps as c (c.comp.id)}
              <tr class:dimr={!c.comp.ranked}>
                <td class="who"><button class="tft-link" onclick={() => go({ name: 'tftComps', patch, tier: isRiotRegion(region) ? undefined : tier, comp: c.comp.id })}>{compName(c.comp, nameOf)}</button>{#if c.holder}<TftUnit id={c.holder} size={22} title="" bare />{/if}</td>
                <td>{dec(c.avgPlace, 2)}</td>
                <td title={t('tft.boardsTip', num(c.boards))}>{compact(c.boards)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <div class="tft-empty"><b>{t('tft.itemNoComps')}</b></div>
      {/if}
    </section>
  </div>
  <p class="tft-note">{t(exact ? 'tft.itemsExact' : 'tft.itemsEstimate')}</p>
</div>

<style>
  .head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 14px;
    padding-bottom: 8px;
  }
  .nm {
    display: grid;
    gap: 2px;
  }
  .nm b {
    font: 600 16px var(--font-score);
  }
  .kind {
    font: 600 11.5px var(--font-ui);
    color: var(--text-3);
  }
  .rec {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    margin-left: auto;
  }
  .lab {
    font: 600 11.5px var(--font-score);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--text-3);
    margin-right: 4px;
  }
  .op {
    color: var(--text-3);
    font-weight: 700;
  }
  .names {
    color: var(--text-2);
    font-size: 12.5px;
    margin-left: 6px;
  }
  .dimr {
    opacity: 0.65;
  }
  .tft-link {
    font: 600 13px var(--font-ui);
  }
</style>
