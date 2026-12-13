<script lang="ts">
  /** Where each unit stands: pick a unit to see its most used hexes as a heat map, or a common formation. */
  import Segmented from '../Segmented.svelte';
  import HexBoard, { type HexCell } from './HexBoard.svelte';
  import TftUnit from './TftUnit.svelte';
  import { num } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { heat, ratePct, type TftComp } from '../../lib/tft';
  import { label } from '../../lib/tft.svelte';

  let { comp }: { comp: TftComp } = $props();

  const pos = $derived(comp.positions);
  const units = $derived(pos?.units.filter((u) => u.hexes.length) ?? []);
  const formations = $derived(pos?.boards?.filter((b) => b.hexes.length) ?? []);
  let view = $state<'units' | 'formations'>('units');
  let unit = $state<string | null>(null);
  let form = $state(0);
  const cur = $derived(units.find((u) => u.unit === unit) ?? units.find((u) => u.unit === comp.carry) ?? units[0]);
  const kind = $derived(pos?.rateKind ?? 'unknown');
  const rateName = $derived(kind === 'top4' ? t('tft.top4') : kind === 'top1' ? t('tft.win') : t('tft.tencentRate'));
  const n = $derived(num(comp.boards));

  const cells = $derived.by((): HexCell[] => {
    if (view === 'formations' && formations[form]) {
      const f = formations[form];
      return f.hexes.map((h) => ({ row: h.row, col: h.col, unit: h.unit, title: label('unit', h.unit) }));
    }
    if (!cur) return [];
    const max = Math.max(...cur.hexes.map((h) => h.share));
    return cur.hexes.map((h) => ({
      row: h.row,
      col: h.col,
      heat: heat(h.share, max),
      top: `${ratePct(h.share).replace(/\.0$/, '')}%`,
      sub: `${ratePct(h.rate).replace(/\.0$/, '')}%`,
      title: t('tft.hexTip', label('unit', cur.unit), ratePct(h.share), rateName, ratePct(h.rate), n),
    }));
  });
</script>

<section class="tft-sect">
  <h4 class="tft-h">{t('tft.positioning')}<small>{t('tft.positioningN', n)}</small></h4>
  {#if units.length}
    {#if formations.length}
      <div class="sw"><Segmented
        label={t('tft.positioning')}
        value={view}
        options={[
          { value: 'units', label: t('tft.byUnit') },
          { value: 'formations', label: t('tft.formations') },
        ]}
        onchange={(v) => (view = v)}
      /></div>
    {/if}
    <div class="wrap">
      <HexBoard {cells} />
      <div class="side">
        {#if view === 'formations' && formations.length}
          <div class="list">
            {#each formations as f, i (i)}
              <button class="pick" class:on={i === form} onclick={() => (form = i)} title={t('tft.formationTip', ratePct(f.share), rateName, ratePct(f.rate), n)}>
                <span>{t('tft.formation', i + 1)}</span><small class="num">{ratePct(f.share)}% · {rateName} {ratePct(f.rate)}%</small>
              </button>
            {/each}
          </div>
        {:else}
          <div class="list">
            {#each units as u (u.unit)}
              <button class="pick" class:on={u.unit === cur?.unit} onclick={() => (unit = u.unit)} aria-pressed={u.unit === cur?.unit}>
                <TftUnit id={u.unit} size={26} title="" bare /><span class="nm">{label('unit', u.unit)}</span>
              </button>
            {/each}
          </div>
        {/if}
        <p class="tft-note">
          {#if view === 'units'}{t('tft.heatNote', rateName)}{:else}{t('tft.formationNote')}{/if}
          {#if kind === 'unknown'} {t('tft.rateUnknown')}{/if}
        </p>
      </div>
    </div>
  {:else}
    <div class="tft-empty"><b>{t('tft.noPositions')}</b><span>{t('tft.noPositionsHint')}</span></div>
  {/if}
</section>

<style>
  .sw {
    display: flex;
  }
  .sw :global(.seg) {
    flex: none;
  }
  .wrap {
    display: flex;
    gap: 28px;
    align-items: flex-start;
    flex-wrap: wrap;
    padding: 6px 4px;
  }
  .side {
    flex: 1;
    min-width: 240px;
    display: grid;
    gap: 10px;
  }
  .list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .pick {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 4px 10px 4px 5px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    box-shadow: inset 0 0 0 1px var(--seam);
    color: var(--text-2);
    font-size: 12.5px;
    font-weight: 600;
    transition: background 120ms, color 120ms;
  }
  .pick small {
    color: var(--text-3);
  }
  .pick :global(.u) {
    margin-top: 0;
  }
  .pick:hover:not(.on) {
    background: var(--panel-3);
    color: var(--text);
  }
  .pick.on {
    color: var(--you);
    box-shadow: inset 0 0 0 1px var(--you);
    background: color-mix(in oklab, var(--you) 9%, var(--bg-sunk));
  }
</style>
