<script lang="ts">
  /** Final boards by level (with the share of boards ending there), and the component order for the carousel. */
  import Segmented from '../Segmented.svelte';
  import TftIcon from './TftIcon.svelte';
  import TftTraitChip from './TftTraitChip.svelte';
  import TftUnit from './TftUnit.svelte';
  import { dec, num } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { modalStar, ratePct, type TftComp } from '../../lib/tft';
  import { label } from '../../lib/tft.svelte';

  let { comp }: { comp: TftComp } = $props();

  const share = (lv: number) => comp.levels.find((l) => l.level === lv);
  const levels = $derived(comp.byLevel.filter((l) => l.boards.length));
  let pick = $state<number | null>(null);
  const level = $derived(levels.find((l) => l.level === pick) ?? [...levels].sort((a, b) => (share(b.level)?.share ?? 0) - (share(a.level)?.share ?? 0))[0]);
  const build = $derived(comp.builds[0]);
  const trans = $derived((comp.transitions ?? []).filter((x) => x.boards.length).sort((a, c) => a.level - c.level));
  let tpick = $state<number | null>(null);
  const tcur = $derived(trans.find((x) => x.level === tpick) ?? trans[0]);
  const starOf = (u: string) => modalStar(comp.keyUnits.find((k) => k.unit === u)?.stars);
</script>

{#if tcur}
  <section class="tft-sect">
    <h4 class="tft-h">{t('tft.earlyBoards')}<small>{t('tft.earlyBoardsNote')}</small></h4>
    <div class="sw"><Segmented label={t('tft.level')} value={tcur.level} options={trans.map((x) => ({ value: x.level, label: t('tft.levelN', x.level) }))} onchange={(v) => (tpick = v)} /></div>
    <div class="boards">
      {#each tcur.boards as b, i (i)}
        <div class="board">
          <div class="units">
            {#each b.units as u (u)}<span class="chg" class:add={b.added.includes(u)} title={b.added.includes(u) ? t('tft.added', label('unit', u)) : ''}><TftUnit id={u} size={32} stars={starOf(u)} /></span>{/each}
            {#each b.dropped as u (u)}<span class="chg drop" title={t('tft.dropped', label('unit', u))}><TftUnit id={u} size={32} bare core={false} /></span>{/each}
          </div>
          <dl class="stats">
            <div title={t('tft.earlyShareTip', ratePct(b.share), num(b.n))}><dt>{t('tft.share')}</dt><dd class="num">{ratePct(b.share)}%</dd></div>
            <div title={t('tft.rateUnknown')}><dt>{t('tft.tencentRate')}</dt><dd class="num">{ratePct(b.rate)}%</dd></div>
            <div title={t('tft.boardsTip', num(b.n))}><dt>n</dt><dd class="num">{num(b.n)}</dd></div>
          </dl>
        </div>
      {/each}
    </div>
    <p class="tft-note">{t('tft.earlyLegend')}</p>
  </section>
{/if}

<section class="tft-sect">
  <h4 class="tft-h">{t('tft.finalBoards')}<small>{t('tft.finalBoardsNote')}</small></h4>
  {#if level}
    <div class="sw"><Segmented
      label={t('tft.level')}
      value={level.level}
      options={levels.map((l) => ({ value: l.level, label: t('tft.levelShare', l.level, ratePct(share(l.level)?.share ?? 0)), hint: t('tft.levelTip', l.level, num(share(l.level)?.boards ?? 0), dec(l.avgPlace, 2)) }))}
      onchange={(v) => (pick = v)}
    /></div>
    <p class="tft-note">{t('tft.levelLine', level.level, num(share(level.level)?.boards ?? 0), dec(level.avgPlace, 2))}</p>
    <div class="boards">
      {#each level.boards as b, i (i)}
        <div class="board">
          <div class="units">{#each b.units as u (u)}<TftUnit id={u} size={32} stars={starOf(u)} />{/each}</div>
          <div class="tft-chips">{#each b.traits as tr (tr.id)}<TftTraitChip trait={tr} size={16} />{/each}</div>
          <dl class="stats">
            <div title={t('tft.placeTip', dec(b.avgPlace, 2), '-', num(b.boards))}><dt>{t('tft.avgPlace')}</dt><dd class="num">{dec(b.avgPlace, 2)}</dd></div>
            <div title={t('tft.top4Tip', ratePct(b.top4), num(b.boards))}><dt>{t('tft.top4')}</dt><dd class="num">{ratePct(b.top4)}%</dd></div>
            <div title={t('tft.winTip', ratePct(b.top1), num(b.boards))}><dt>{t('tft.win')}</dt><dd class="num">{ratePct(b.top1)}%</dd></div>
            <div title={t('tft.boardsTip', num(b.boards))}><dt>n</dt><dd class="num">{num(b.boards)}</dd></div>
          </dl>
        </div>
      {/each}
    </div>
  {:else}
    <div class="tft-empty"><b>{t('tft.noBoards')}</b><span>{t('tft.noBoardsHint')}</span></div>
  {/if}
</section>

<section class="tft-sect">
  <h4 class="tft-h">{t('tft.carousel')}{#if build}<small>{t('tft.topBuildN', num(build.boards))}</small>{/if}</h4>
  {#if build && build.components.list.length}
    <div class="comps">
      {#each build.components.list as c (c.id)}
        <span class="comp" class:core={c.core} title={`${label('item', c.id)}${c.core ? ' - ' + t('tft.coreComponent') : ''}`}>
          <TftIcon kind="item" id={c.id} size={30} title="" />
          <b class="num">×{c.count}</b>
        </span>
      {/each}
    </div>
    <p class="tft-note"><span class="key"></span>{t('tft.coreComponentNote')}</p>
    {#if build.components.notCrafted.length}
      <p class="tft-note">{t('tft.notCrafted')}: {build.components.notCrafted.map((i) => label('item', i)).join(', ')}</p>
    {/if}
  {:else}
    <div class="tft-empty"><b>{t('tft.noComponents')}</b></div>
  {/if}
</section>

<style>
  .sw {
    display: flex;
  }
  .sw :global(.seg) {
    flex: none;
  }
  .boards {
    display: grid;
    gap: 6px;
  }
  .board {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px 16px;
    align-items: center;
    padding: 8px 10px;
    background: var(--bg-sunk);
    border-radius: var(--r-lg);
  }
  .units {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .board .tft-chips {
    grid-column: 1;
  }
  .stats {
    grid-column: 2;
    grid-row: 1 / span 2;
    display: grid;
    grid-auto-flow: column;
    gap: 14px;
    margin: 0;
    text-align: center;
  }
  .stats dt {
    font-size: 10.5px;
    color: var(--text-3);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .stats dd {
    margin: 0;
    font-size: 13.5px;
  }
  .chg.add :global(.frame) {
    box-shadow: 0 0 0 2px var(--win);
  }
  .chg.drop {
    opacity: 0.45;
    filter: grayscale(0.7);
  }
  .comps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .comp {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px 3px 3px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    box-shadow: inset 0 0 0 1px var(--seam);
    color: var(--text-3);
  }
  .comp.core {
    box-shadow: inset 0 0 0 1px var(--you);
    color: var(--you);
    background: color-mix(in oklab, var(--you) 10%, var(--bg-sunk));
  }
  .key {
    display: inline-block;
    width: 9px;
    height: 9px;
    margin-right: 6px;
    border-radius: 2px;
    box-shadow: inset 0 0 0 1px var(--you);
    background: color-mix(in oklab, var(--you) 10%, var(--bg-sunk));
  }
</style>
