<script lang="ts">
  /**
   * A unit's detail under its row: the Item Assistant, its best items and full 3-item builds (both
   * narrowed and re-ranked by what the player holds), the comps it is in (a link to each in TFT
   * Comps) and its place and play rate day by day.
   */
  import TftAssistant from './TftAssistant.svelte';
  import TftIcon from './TftIcon.svelte';
  import TftSeriesChart from './TftSeriesChart.svelte';
  import RefUnitBlock from './ref/RefUnitBlock.svelte';
  import TftUnit from './TftUnit.svelte';
  import { compact, dec, num } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { compName, isRiotRegion, ratePct, type TftBracket, type TftStats, type TftUnitStat } from '../../lib/tft';
  import { go } from '../../lib/state.svelte';
  import { currentRegion, historyState, label, nameOf, sectionOn, setState, tierState } from '../../lib/tft.svelte';
  import { hasTip } from '../../lib/tft-tip.svelte';
  import { assistant } from '../../lib/tft-page.svelte';
  import { assistBuilds, assistItems, compsWithUnit, type Fit } from '../../lib/tft-stats';

  let { unit, data, patch, tier, exact = false }: { unit: TftUnitStat; data: TftStats; patch: string; tier: TftBracket; exact?: boolean } = $props();
  const region = $derived(currentRegion());

  const set = $derived(setState(patch)?.data);
  const hist = $derived(historyState(region, tier));
  const comps = $derived.by(() => {
    const s = tierState(patch, region, tier);
    return s?.data ? compsWithUnit(s.data.comps, unit.unit).slice(0, 8) : null;
  });
  const items = $derived(assistItems(unit.items, assistant.held, set));
  const builds = $derived(assistBuilds(unit.builds, assistant.held, set));
  const n = $derived(unit.boards == null ? '?' : num(unit.boards));
  const fitText = (f: Fit) => t(`tft.fit.${f}`);
</script>

<div class="sdetail">
  <div class="head">
    <TftUnit id={unit.unit} size={44} title="" bare />
    <div class="nm">
      <b>{label('unit', unit.unit)}</b>
      <span class="tft-chips">
        {#each unit.traits as tr (tr)}<span class="tr"><TftIcon kind="trait" id={tr} size={16} title="" />{label('trait', tr)}</span>{/each}
      </span>
    </div>
    <span class="tft-note">{t('tft.unitDetailN', n)}</span>
  </div>

  {#if hasTip('unit', unit.unit)}
    <section class="tft-sect">
      <h4 class="tft-h">{t('tft.ref.abilityStats')}</h4>
      <RefUnitBlock id={unit.unit} note />
    </section>
  {/if}

  <TftAssistant {set} fallback={[...unit.items.map((i) => i.item), ...unit.builds.flatMap((b) => b.items)]} />

  <div class="dgrid">
    <section class="tft-sect">
      <h4 class="tft-h">{t('tft.bestItems')}<small>{t('tft.bestItemsNote')}</small></h4>
      {#if items.length}
        <table class="tt">
          <thead><tr><th>{t('tft.item')}</th><th>{t('tft.shareOfUnit')}</th><th>{t('tft.avgPlace')}</th><th>n</th></tr></thead>
          <tbody>
            {#each items as { row: it, fit } (it.item)}
              <tr>
                <td class="who"><TftIcon kind="item" id={it.item} size={26} title="" />{label('item', it.item)}{#if fit !== 'none'}<span class="fits {fit}">{fitText(fit)}</span>{/if}</td>
                <td title={t('tft.unitItemTip', label('item', it.item), ratePct(it.share), dec(it.avgPlace, 2), num(it.n))}>{ratePct(it.share)}%</td>
                <td>{dec(it.avgPlace, 2)}</td>
                <td title={t('tft.boardsTip', num(it.n))}>{compact(it.n)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <div class="tft-empty"><b>{assistant.held.length ? t('tft.assistantNoFit') : t('tft.noItems')}</b></div>
      {/if}
    </section>

    <section class="tft-sect">
      <h4 class="tft-h">{t('tft.buildsOf')}<small>{t('tft.buildsOfNote')}</small></h4>
      {#if builds.length}
        <table class="tt">
          <thead><tr><th>{t('tft.build')}</th><th>{t('tft.shareOfCarry')}</th><th>{t('tft.avgPlace')}</th><th>n</th></tr></thead>
          <tbody>
            {#each builds as { row: b, fits } (b.items.join('+'))}
              {@const best = fits.includes('have') ? 'have' : fits.includes('craft') ? 'craft' : fits.includes('part') ? 'part' : 'none'}
              <tr>
                <td class="who">
                  {#each b.items as it, k (k + it)}<span class="bi" title="{label('item', it)}{fits[k] !== 'none' ? ` - ${fitText(fits[k])}` : ''}"><TftIcon kind="item" id={it} size={26} title="" />{#if fits[k] !== 'none'}<i class="dot {fits[k]}"></i>{/if}</span>{/each}{#if best !== 'none'}<span class="fits {best}">{fitText(best)}</span>{/if}
                </td>
                <td title={t('tft.buildShareTip', ratePct(b.share), num(b.n))}>{ratePct(b.share)}%</td>
                <td>{dec(b.avgPlace, 2)}</td>
                <td title={t('tft.boardsTip', num(b.n))}>{compact(b.n)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <div class="tft-empty"><b>{assistant.held.length ? t('tft.assistantNoFit') : t('tft.noBuilds')}</b></div>
      {/if}
    </section>
  </div>

  <section class="tft-sect">
    <h4 class="tft-h">{t('tft.unitComps')}<small>{t('tft.unitCompsNote')}</small></h4>
    {#if comps === null}
      <p class="tft-note">{t('common.loading')}</p>
    {:else if comps.length}
      <table class="tt">
        <thead><tr><th>{t('tft.comp')}</th><th>{t('tft.inComp')}</th><th>{t('tft.avgPlaceUnit')}</th><th>{t('tft.boards')}</th></tr></thead>
        <tbody>
          {#each comps as c (c.comp.id)}
            <tr class:dimr={!c.comp.ranked}>
              <td class="who"><button class="tft-link" onclick={() => go({ name: 'tftComps', patch, tier: isRiotRegion(region) ? undefined : tier, comp: c.comp.id })}>{compName(c.comp, nameOf)}</button>{#if !c.comp.ranked}<span class="small-tag">{t('tft.small')}</span>{/if}</td>
              <td title={t('tft.unitTip', ratePct(c.share), num(c.comp.boards))}>{ratePct(c.share)}%</td>
              <td>{dec(c.avgPlace, 2)}</td>
              <td>{num(c.comp.boards)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <div class="tft-empty"><b>{t('tft.unitNoComps')}</b></div>
    {/if}
  </section>

  {#if sectionOn('trends')}
    <section class="tft-sect">
      <h4 class="tft-h">{t('tft.byDate')}<small>{t('tft.byDateUnit')}</small></h4>
      {#if hist?.data}<TftSeriesChart history={hist.data} kind="units" id={unit.unit} />{:else if hist?.status === 'loading' || !hist}<p class="tft-note">{t('common.loading')}</p>{:else}<p class="tft-note">{t(isRiotRegion(region) ? 'tft.noHistoryRiot' : 'tft.trendNone')}</p>{/if}
    </section>
  {/if}
  <p class="tft-note">{exact ? t('tft.unitsExact', ratePct(unit.playRate)) : t('tft.unitsEstimate', ratePct(unit.playRate), data.estimates.unitsPerBoard)}</p>
</div>

<style>
  .head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 12px;
    padding-bottom: 8px;
  }
  .nm {
    display: grid;
    gap: 4px;
  }
  .nm b {
    font: 600 16px var(--font-score);
  }
  .tr {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 7px 0 3px;
    border-radius: var(--r-md);
    background: var(--panel-3);
    color: var(--text-2);
    font: 500 12px var(--font-ui);
  }
  .head .tft-note {
    margin-left: auto;
  }
  :global(.tt td.who) :global(.fits) {
    margin-left: 4px;
  }
  .bi {
    position: relative;
    display: inline-flex;
  }
  .dot {
    position: absolute;
    right: -2px;
    bottom: -2px;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    border: 2px solid var(--panel-2);
    background: var(--text-3);
  }
  .dot.have,
  .dot.craft {
    background: var(--win);
  }
  .dot.part {
    background: var(--warn);
  }
  .dimr {
    opacity: 0.65;
  }
  .tft-link {
    font: 600 13px var(--font-ui);
  }
</style>
