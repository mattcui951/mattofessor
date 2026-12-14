<script lang="ts">
  /** One comp in the list, MetaTFT style: tier, name and plan, traits over units, then the numbers. Opens its detail under it. */
  import Grade from '../Grade.svelte';
  import Icon from '../Icon.svelte';
  import TftTraitChip from './TftTraitChip.svelte';
  import TftUnit from './TftUnit.svelte';
  import { dec, num } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { compLineup, compName, isRiotRegion, levelPlan, modalStar, ratePct, tierLetter, type TftComp } from '../../lib/tft';
  import { costOf, currentRegion, marks, nameOf, toggleMark } from '../../lib/tft.svelte';
  import { content } from '../../lib/content.svelte';
  import { i18n } from '../../lib/i18n.svelte';
  import { pickText } from '../../lib/tft-guide';

  let { comp, base, open, ontoggle, floor }: { comp: TftComp; base: number; open: boolean; ontoggle: () => void; floor: number } = $props();

  const letter = $derived(tierLetter(comp.avgPlace, comp.ci95, base, comp.ranked));
  const plan = $derived(levelPlan(comp, costOf));
  const generated = $derived(compName(comp, nameOf));
  const guide = $derived(content.data.tftGuides?.[comp.id]);
  const custom = $derived(pickText(guide?.name, i18n.lang));
  const name = $derived(custom || generated);
  const fav = $derived(marks.fav.includes(comp.id));
  const n = $derived(num(comp.boards));
  const planText = $derived(plan ? (plan.kind === 'reroll' ? t('tft.planReroll', plan.level) : plan.kind === 'fast8' ? t('tft.planFast8') : plan.kind === 'fast9' ? t('tft.planFast9') : t('tft.planLevel', plan.level)) : '');

  const units = $derived(compLineup(comp));
  const starOf = (u: string) => modalStar(comp.keyUnits.find((k) => k.unit === u)?.stars);
  const tipUnit = (u: string) => {
    const k = comp.keyUnits.find((x) => x.unit === u);
    return k ? t('tft.unitTip', ratePct(k.share), num(comp.boards)) : '';
  };
</script>

<div class="row" class:open class:small={!comp.ranked} style:--accent={letter ? `var(--tier-${letter})` : undefined}>
  <button class="main" aria-expanded={open} aria-label={name} onclick={ontoggle}>
    <span class="tier">
      {#if letter}<Grade tier={letter} size={26} title={t('tft.tierTip', letter)} />{:else}<span class="dash" title={t('tft.smallTip', num(comp.boards), num(floor))}>-</span>{/if}
    </span>
    <span class="who">
      <b class="name">{name}</b>
      {#if custom}<span class="gen">{generated}</span>{/if}
      <span class="tags">
        {#if planText}<span class="plan">{planText}</span>{/if}
        {#if guide?.difficulty}<span class="diff {guide.difficulty}" title={t('tft.g.diffTip', t('tft.g.diff.' + guide.difficulty))}>{t('tft.g.diff.' + guide.difficulty)}</span>{/if}
        {#if !comp.ranked}<span class="small-tag" title={t('tft.smallTip', num(comp.boards), num(floor))}>{t('tft.small')}</span>{/if}
      </span>
    </span>
    <span class="mid">
      <span class="traits">{#each comp.traits as tr (tr.id)}<TftTraitChip trait={tr} size={16} />{/each}</span>
      <span class="units">
        {#each units as x (x.u)}
          <TftUnit id={x.u} size={26} core={x.core} stars={starOf(x.u)} items={x.items} suggested={x.suggested} title={tipUnit(x.u)} />
        {/each}
      </span>
    </span>
    <span class="st place" title={t('tft.placeTip', dec(comp.avgPlace, 2), dec(comp.ci95, 2), n)}>
      <b class="num">{dec(comp.avgPlace, 2)}</b><small>±{dec(comp.ci95, 2)}</small>
    </span>
    <span class="st" title={t('tft.top4Tip', ratePct(comp.top4), n)}><b class="num">{ratePct(comp.top4)}%</b></span>
    <span class="st" title={t('tft.winTip', ratePct(comp.top1), n)}><b class="num">{ratePct(comp.top1)}%</b></span>
    <span class="st" title={t(isRiotRegion(currentRegion()) ? 'tft.playTipRiot' : 'tft.playTip', ratePct(comp.playRate), n)}><b class="num">{ratePct(comp.playRate)}%</b></span>
    <span class="st" title={t('tft.boardsTip', n)}><b class="num n">{n}</b></span>
    <span class="chev" class:up={open} aria-hidden="true"><Icon name="chevron-down" size={15} /></span>
  </button>
  <span class="acts">
    <button class="icon-btn sm" class:on={fav} aria-pressed={fav} title={fav ? t('tft.unfav') : t('tft.fav')} onclick={() => toggleMark('fav', comp.id)}><Icon name={fav ? 'star-on' : 'star'} size={15} /></button>
    <button class="icon-btn sm" title={t('tft.hide')} aria-label={t('tft.hide')} onclick={() => toggleMark('hidden', comp.id)}><Icon name="close" size={14} /></button>
  </span>
</div>

<style>
  .row {
    position: relative;
    container-type: inline-size;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 70px;
    align-items: center;
    column-gap: 4px;
    background: var(--panel);
    border-radius: var(--r-lg);
    box-shadow: inset 3px 0 0 var(--accent, var(--seam));
    transition: background 120ms;
  }
  .row:hover {
    background: var(--panel-2);
  }
  .row.open {
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
    background: var(--panel-2);
  }
  .row.small {
    opacity: 0.62;
  }
  .row.small:hover,
  .row.small.open {
    opacity: 0.9;
  }
  .main {
    display: grid;
    grid-template-columns: var(--cols);
    align-items: center;
    column-gap: 6px;
    min-width: 0;
    padding: 8px 0 8px 12px;
    text-align: left;
    color: inherit;
  }
  .tier {
    display: grid;
    place-items: center;
  }
  .dash {
    color: var(--text-3);
    font: 700 16px var(--font-score);
  }
  .who {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .name {
    font: 600 14px/1.2 var(--font-score);
    overflow-wrap: anywhere;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .plan,
  .small-tag {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 6px;
    border-radius: var(--r-sm);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .plan {
    background: var(--panel-3);
    color: var(--text-2);
  }
  .diff {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 6px;
    border-radius: var(--r-sm);
    border: 1px dashed currentColor;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .diff.easy {
    color: var(--win);
  }
  .diff.medium {
    color: var(--objective);
  }
  .diff.hard {
    color: var(--death);
  }
  .gen {
    color: var(--text-3);
    font-size: 11px;
    overflow-wrap: anywhere;
  }
  .small-tag {
    background: color-mix(in oklab, var(--warn) 16%, transparent);
    color: var(--warn);
  }
  .mid {
    display: grid;
    gap: 5px;
    min-width: 0;
  }
  .traits,
  .units {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .units {
    gap: 3px 6px;
    padding-inline: 2px;
  }
  .st {
    display: grid;
    justify-items: center;
    line-height: 1.15;
    min-width: 0;
  }
  .st b {
    font-size: 14px;
  }
  .st small {
    font-size: 10.5px;
    color: var(--text-3);
    font-family: var(--font-score);
  }
  .st .n {
    color: var(--text-2);
    font-size: 12.5px;
  }
  .place b {
    color: var(--win);
  }
  .acts {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0;
    padding-right: 26px;
  }
  .acts .icon-btn.on {
    color: var(--objective);
  }
  .chev {
    position: absolute;
    top: 50%;
    right: 6px;
    translate: 0 -50%;
    display: grid;
    place-items: center;
    width: 20px;
    height: 26px;
    color: var(--text-3);
    transition: transform 160ms var(--ease-out);
  }
  .chev.up {
    transform: rotate(180deg);
  }
  @container (min-width: 1020px) {
    .units {
      --tft-portrait-size: 32px;
      --tft-item-size: 14px;
      --tft-item-gap: 2px;
    }
  }
  @container (max-width: 930px) {
    .main {
      row-gap: 6px;
    }
    .mid {
      grid-column: 2 / -1;
      grid-row: 2;
    }
    .place {
      grid-column: 4;
    }
  }
  @container (790px <= width <= 930px) {
    .tier, .who {
      grid-row: 1 / 3;
    }
    .mid {
      display: contents;
    }
    .units {
      grid-column: 3 / -1;
      grid-row: 2;
    }
  }
  @container (width < 790px) {
    .who {
      grid-column: 2 / 4;
    }
  }
</style>
