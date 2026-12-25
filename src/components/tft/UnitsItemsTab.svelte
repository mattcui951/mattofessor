<script lang="ts">
  /** Key units (share, stars, items, place), the best items per unit, the best holders per item, and every build with enough boards. */
  import TftIcon from './TftIcon.svelte';
  import TftTraitChip from './TftTraitChip.svelte';
  import TftUnit from './TftUnit.svelte';
  import { dec, num } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { compLineup, modalStar, ratePct, signed, threeStarShare, type TftComp } from '../../lib/tft';
  import { label } from '../../lib/tft.svelte';

  let { comp, floor }: { comp: TftComp; floor: { build: number; option: number } } = $props();

  const KINDS = ['emblem', 'radiant', 'artifact', 'item'];
  const holders = $derived([...comp.itemHolders].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)));
  const kindText = (k: string) => (KINDS.includes(k) ? t(`tft.kind.${k}`) : k);
  const starPct = (s: number) => Math.round(s * 100);
  const only3 = $derived(comp.keyUnits.length > 0 && comp.keyUnits.every((k) => k.stars.length === 1));
  const starOf = (u: string) => modalStar(comp.keyUnits.find((k) => k.unit === u)?.stars);
</script>

<section class="tft-sect">
  <h4 class="tft-h">{t('tft.keyUnits')}<small>{t('tft.keyUnitsNote', num(comp.boards))}</small></h4>
  <table class="tt">
    <thead>
      <tr>
        <th>{t('tft.unit')}</th>
        <th>{t('tft.inComp')}</th>
        <th class="stars-h">{t(only3 ? 'tft.stars3' : 'tft.stars')}</th>
        <th>{t('tft.itemsHeld')}</th>
        <th>{t('tft.avgPlace')}</th>
        <th>{t('tft.top4')}</th>
        <th>{t('tft.change')}</th>
      </tr>
    </thead>
    <tbody>
      {#each comp.keyUnits as k (k.unit)}
        <tr>
          <td class="who"><TftUnit id={k.unit} size={28} title="" bare />{label('unit', k.unit)}</td>
          <td title={t('tft.unitTip', ratePct(k.share), num(comp.boards))}>{ratePct(k.share)}%<small class="dim"> · {num(Math.round(k.share * comp.boards))}</small></td>
          <td class="stars-c">
            {#if k.stars.length === 1}
              {@const s = threeStarShare(k.stars)}
              <span class="bar" title={t('tft.star3Tip', starPct(s))}><span class="s3" style="width:{s * 100}%">{s >= 0.2 ? starPct(s) : ''}</span></span>
            {:else}
              <span class="bar" title={t('tft.starsTip', starPct(k.stars[0] ?? 0), starPct(k.stars[1] ?? 0), starPct(k.stars[2] ?? 0))}>
                {#each k.stars as s, i (i)}<span class="s{i + 1}" style="flex:{s}">{s >= 0.2 ? starPct(s) : ''}</span>{/each}
              </span>
            {/if}
          </td>
          <td>{dec(k.items, 1)}</td>
          <td title={t('tft.placeTip', dec(k.avgPlace, 2), '-', num(Math.round(k.share * comp.boards)))}>{dec(k.avgPlace, 2)}</td>
          <td>{ratePct(k.top4)}%</td>
          <td class={k.change === undefined ? 'dim' : k.change < 0 ? 'good' : k.change > 0 ? 'bad' : 'dim'} title={t('tft.changeTip')}>{k.change === undefined ? '-' : signed(k.change)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</section>

<section class="tft-sect">
  <h4 class="tft-h">{t('tft.unitItems')}<small>{t('tft.optionFloor', floor.option)}</small></h4>
  {#if comp.unitItems.length}
    <div class="rows">
      {#each comp.unitItems as u (u.unit)}
        <div class="line">
          <span class="lead"><TftUnit id={u.unit} size={28} title="" bare />{label('unit', u.unit)}</span>
          <span class="opts">
            {#each u.items as it (it.id)}
              <span class="opt" title={t('tft.optionTip', label('item', it.id), dec(it.avgPlace, 2), num(it.boards))}>
                <TftIcon kind="item" id={it.id} size={26} title="" />
                <b class="num">{dec(it.avgPlace, 2)}</b><small class="num">n {num(it.boards)}</small>
              </span>
            {/each}
          </span>
        </div>
      {/each}
    </div>
  {:else}
    <div class="tft-empty"><b>{t('tft.noItems')}</b></div>
  {/if}
</section>

<section class="tft-sect">
  <h4 class="tft-h">{t('tft.holders')}<small>{t('tft.optionFloor', floor.option)}</small></h4>
  {#if holders.length}
    <div class="rows">
      {#each holders as h (h.item)}
        <div class="line">
          <span class="lead"><TftIcon kind="item" id={h.item} size={28} title="" />{label('item', h.item)}<em class="kind {h.kind}">{kindText(h.kind)}</em></span>
          <span class="opts">
            {#each h.holders as u (u.unit)}
              <span class="opt" title={t('tft.holderTip', label('unit', u.unit), dec(u.avgPlace, 2), ratePct(u.top4), ratePct(u.top1), num(u.boards))}>
                <TftUnit id={u.unit} size={26} title="" bare />
                <b class="num">{dec(u.avgPlace, 2)}</b><small class="num">n {num(u.boards)}</small>
              </span>
            {/each}
          </span>
        </div>
      {/each}
    </div>
  {:else}
    <div class="tft-empty"><b>{t('tft.noHolders')}</b></div>
  {/if}
</section>

<section class="tft-sect">
  <h4 class="tft-h">{t('tft.builds')}<small>{t('tft.buildFloor', floor.build)}</small></h4>
  <div class="builds">
    {#each comp.builds as b, i (i)}
      <div class="build">
        <div class="bl">
          <div class="units">
            {#each compLineup(comp, b) as x (x.u)}
              <TftUnit id={x.u} size={30} stars={starOf(x.u)} core={x.core} items={x.items} suggested={x.suggested} />
            {/each}
          </div>
          <div class="tft-chips">{#each b.minorTraits as tr (tr.id)}<TftTraitChip trait={tr} size={14} />{/each}</div>
          <div class="tft-chips" title={t('tft.coreComponentNote')}>
            {#each b.components.list as c (c.id)}
              <span class="cmp" class:core={c.core} title={`${label('item', c.id)}${c.core ? ' - ' + t('tft.coreComponent') : ''}`}><TftIcon kind="item" id={c.id} size={20} title="" /><b class="num">×{c.count}</b></span>
            {/each}
          </div>
        </div>
        <dl class="stats">
          <div title={t('tft.placeTip', dec(b.avgPlace, 2), dec(b.ci95, 2), num(b.boards))}><dt>{t('tft.avgPlace')}</dt><dd class="num">{dec(b.avgPlace, 2)}<small>±{dec(b.ci95, 2)}</small></dd></div>
          <div title={t('tft.top4Tip', ratePct(b.top4), num(b.boards))}><dt>{t('tft.top4')}</dt><dd class="num">{ratePct(b.top4)}%</dd></div>
          <div title={t('tft.winTip', ratePct(b.top1), num(b.boards))}><dt>{t('tft.win')}</dt><dd class="num">{ratePct(b.top1)}%</dd></div>
          <div title={t('tft.boardsTip', num(b.boards))}><dt>n</dt><dd class="num">{num(b.boards)}</dd></div>
        </dl>
      </div>
    {/each}
  </div>
  {#if comp.hiddenBuilds > 0}<p class="tft-note">{t('tft.hiddenBuilds', comp.hiddenBuilds, floor.build)}</p>{/if}
</section>

<style>
  .stars-h,
  .stars-c {
    text-align: center !important;
    width: 150px;
  }
  .bar {
    display: flex;
    height: 16px;
    border-radius: var(--r-sm);
    overflow: hidden;
    background: var(--panel-3);
    font: 600 10.5px/16px var(--font-score);
    text-align: center;
    color: var(--bg);
  }
  .bar span {
    min-width: 0;
    overflow: hidden;
  }
  .s1 {
    background: #7d8794;
  }
  .s2 {
    background: var(--rar-silver);
  }
  .s3 {
    background: var(--rar-gold);
  }
  .rows {
    display: grid;
    gap: 2px;
  }
  .line {
    display: grid;
    grid-template-columns: 190px minmax(0, 1fr);
    gap: 12px;
    align-items: center;
    padding: 6px 4px;
    border-bottom: 1px solid var(--seam);
  }
  .line:last-child {
    border-bottom: 0;
  }
  .lead {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
    font-size: 13px;
    min-width: 0;
  }
  .kind {
    font-style: normal;
    font-size: 10.5px;
    font-weight: 600;
    padding: 1px 5px;
    border-radius: var(--r-sm);
    background: var(--panel-3);
    color: var(--text-3);
    white-space: nowrap;
  }
  .kind.emblem {
    color: var(--assist);
  }
  .kind.radiant {
    color: var(--objective);
  }
  .kind.artifact {
    color: var(--rar-prismatic);
  }
  .opts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .opt {
    display: inline-grid;
    grid-template-columns: auto auto;
    grid-template-rows: auto auto;
    column-gap: 6px;
    align-items: center;
    padding: 3px 8px 3px 3px;
    background: var(--bg-sunk);
    border-radius: var(--r-md);
  }
  .opt > :first-child {
    grid-row: 1 / span 2;
  }
  .opt b {
    font-size: 12.5px;
    line-height: 1.1;
  }
  .opt small {
    font-size: 10px;
    color: var(--text-3);
    line-height: 1.1;
  }
  .builds {
    display: grid;
    gap: 6px;
  }
  .build {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px 18px;
    align-items: center;
    padding: 8px 10px;
    background: var(--bg-sunk);
    border-radius: var(--r-lg);
  }
  .bl {
    display: grid;
    gap: 6px;
    min-width: 0;
  }
  .units {
    display: flex;
    flex-wrap: wrap;
    gap: 3px 6px;
  }
  .cmp {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 5px 1px 1px;
    border-radius: var(--r-sm);
    color: var(--text-3);
    box-shadow: inset 0 0 0 1px var(--seam);
    font-size: 11px;
  }
  .cmp.core {
    color: var(--you);
    box-shadow: inset 0 0 0 1px var(--you);
    background: color-mix(in oklab, var(--you) 10%, transparent);
  }
  .stats {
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
  .stats small {
    font-size: 10.5px;
    color: var(--text-3);
    margin-left: 2px;
  }
</style>
