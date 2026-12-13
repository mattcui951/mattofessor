<script lang="ts">
  /**
   * The pinned TFT comp card, an in-game window (`tftcard`). A STATIC reference the player chose
   * before the game: it shows the snapshot the backend fixed when the game started
   * (`tft_card_get`), read on load and when the card is shown, never the pin that changes
   * afterwards and never the game. No augments, no live advice. Tabs are clicks only.
   */
  import '../components/tft/tft.css';
  import Icon from '../components/Icon.svelte';
  import Segmented from '../components/Segmented.svelte';
  import HexBoard, { type HexCell } from '../components/tft/HexBoard.svelte';
  import TftIcon from '../components/tft/TftIcon.svelte';
  import TftTraitChip from '../components/tft/TftTraitChip.svelte';
  import TftUnit from '../components/tft/TftUnit.svelte';
  import { listen } from '@tauri-apps/api/event';
  import { api } from '../lib/api';
  import { appearance } from '../lib/appearance.svelte';
  import { i18n, t } from '../lib/i18n.svelte';
  import { label, loadNames } from '../lib/tft.svelte';
  import { isPin, type TftPin } from '../lib/tft-pin';
  import type { TftPlanAction } from '../lib/types';

  let pin = $state<TftPin | null>(null);
  type Tab = 'board' | 'items' | 'plan';
  let tab = $state<Tab>('board');

  async function read() {
    try {
      const v = await api.tftCardGet();
      pin = isPin(v) ? v : null;
    } catch {
      pin = null;
    }
  }
  // Once on load, and again each time the backend shows the card (the same snapshot). Not on `tft-pin`.
  read();
  $effect(() => {
    const un = listen('tft-card', read);
    return () => {
      un.then((f) => f());
    };
  });
  $effect(() => {
    i18n.lang;
    if (pin) loadNames(pin.ddVersion);
  });

  let panel: HTMLElement;
  let inner = $state<HTMLElement>();
  /**
   * The height the content wants (CSS pixels): the window is as tall as this (the backend clamps
   * it to the game), and the body scrolls when it is cut. The panel itself is as tall as the
   * window, so its own height says nothing: add up its parts, the body by its content.
   */
  function wanted(): number {
    let h = 2;
    for (const el of Array.from(panel.children) as HTMLElement[]) {
      if (el.classList.contains('body') && inner) h += inner.offsetHeight + (el.offsetHeight - el.clientHeight) + 20;
      else h += el.offsetHeight;
    }
    return h;
  }
  $effect(() => {
    const ro = new ResizeObserver(() => api.fitTftCard(wanted() * appearance.scale));
    ro.observe(panel);
    for (const el of Array.from(panel.children)) ro.observe(el);
    if (inner) ro.observe(inner);
    return () => ro.disconnect();
  });

  const carryUnits = $derived(pin?.board.filter((u) => u.carry || u.assist) ?? []);
  const recipeOf = (item: string) => pin?.components.recipes.find((r) => r.item === item)?.parts ?? null;
  const starOf = (unit: string) => pin?.board.find((u) => u.unit === unit)?.stars ?? 0;
  const itemsOf = (unit: string) => pin?.board.find((u) => u.unit === unit)?.items ?? [];
  const cells = $derived.by((): HexCell[] =>
    (pin?.position ?? []).map((h) => ({ row: h.row, col: h.col, unit: h.unit, star: starOf(h.unit), items: itemsOf(h.unit), title: label('unit', h.unit) })),
  );
  const ICON: Record<TftPlanAction, 'trend' | 'refresh' | 'timer' | 'lock' | 'nodes'> = { level: 'trend', roll: 'refresh', slowroll: 'timer', hold: 'lock', pivot: 'nodes' };
</script>

<div class="panel" bind:this={panel}>
  <header data-tauri-drag-region>
    <Icon name="pin" size={15} />
    <span class="ttl" data-tauri-drag-region>
      <b data-tauri-drag-region>{pin?.name ?? t('tft.pin.label')}</b>
      <small data-tauri-drag-region>{t('tft.card.note')}</small>
    </span>
    <button class="x" aria-label={t('common.close')} onclick={() => api.hideTftCard()}><Icon name="close" size={14} /></button>
  </header>

  {#if pin}
    <div class="tabs">
      <Segmented
        label={t('tft.tabs')}
        value={tab}
        options={[
          { value: 'board', label: t('tft.card.tabBoard') },
          { value: 'items', label: t('tft.card.tabItems') },
          { value: 'plan', label: t('tft.card.tabPlan') },
        ]}
        onchange={(v) => (tab = v)}
      />
    </div>
    <div class="body">
      <div class="bi" bind:this={inner}>
      {#if tab === 'board'}
        <div class="tft-chips">{#each pin.traits as tr (tr.id)}<TftTraitChip trait={tr} size={16} />{/each}</div>
        <div class="units">
          {#each pin.board as u (u.unit)}
            <span class="cell" class:carry={u.carry} title={u.carry ? t('tft.card.carry') : u.assist ? t('tft.card.assist') : ''}>
              <TftUnit id={u.unit} size={36} stars={u.stars} items={u.items} core={u.core} />
              {#if u.carry}<em>{t('tft.card.carry')}</em>{:else if u.assist}<em class="as">{t('tft.card.assist')}</em>{/if}
            </span>
          {/each}
        </div>
        {#if cells.length}
          <h4 class="tft-h">{t('tft.card.position')}</h4>
          <div class="hex"><HexBoard {cells} w={40} /></div>
        {/if}
      {:else if tab === 'items'}
        {#each carryUnits as u (u.unit)}
          <div class="holder">
            <span class="who"><TftUnit id={u.unit} size={28} bare title="" /><b>{label('unit', u.unit)}</b><small>{u.carry ? t('tft.card.carry') : t('tft.card.assist')}</small></span>
            {#each u.items as it (it)}
              {@const parts = recipeOf(it)}
              <div class="item">
                <TftIcon kind="item" id={it} size={26} />
                <span class="nm">{label('item', it)}</span>
                {#if parts}<span class="rec"><TftIcon kind="item" id={parts[0]} size={20} /><i>+</i><TftIcon kind="item" id={parts[1]} size={20} /></span>{/if}
              </div>
            {:else}
              <p class="tft-note">{t('tft.card.noItems')}</p>
            {/each}
          </div>
        {/each}
        {#if pin.components.list.length}
          <h4 class="tft-h">{t('tft.card.components')}</h4>
          <div class="comps">
            {#each pin.components.list as c (c.id)}
              <span class="comp" class:core={c.core} title={`${label('item', c.id)}${c.core ? ' - ' + t('tft.coreComponent') : ''}`}>
                <TftIcon kind="item" id={c.id} size={26} title="" /><b class="num">×{c.count}</b>
              </span>
            {/each}
          </div>
          <p class="tft-note">{t('tft.coreComponentNote')}</p>
        {/if}
      {:else}
        <p class="tft-note">{pin.plan === 'guide' ? t('tft.card.planGuide') : pin.plan === 'standard' ? t('tft.card.planStd') : t('tft.g.noPlan')}</p>
        {#if pin.levels.length}
          <ol class="steps">
            {#each pin.levels as s, i (i)}
              <li class="step {s.action}">
                <span class="st">{s.stage}</span>
                <b class="act"><Icon name={ICON[s.action]} size={13} />{t(`tft.g.act.${s.action}`)}{#if s.action === 'level' && s.level}<span class="lv">{t('tft.g.levelN', s.level)}</span>{/if}</b>
                {#if s.note}<span class="nt">{s.note}</span>{/if}
              </li>
            {/each}
          </ol>
        {/if}
        {#if pin.early.length}
          <h4 class="tft-h">{t('tft.g.early')}</h4>
          {#each pin.early as b, i (i)}
            <div class="early"><span class="st">{b.stage}</span><span class="us">{#each b.units as u (u)}<TftUnit id={u} size={24} items={b.items[u] ?? []} />{/each}</span></div>
          {/each}
        {/if}
        {#if pin.tips.length}
          <h4 class="tft-h">{t('tft.g.tips')}</h4>
          <ul class="tips">{#each pin.tips as tip, i (i)}<li>{tip}</li>{/each}</ul>
        {/if}
      {/if}
      </div>
    </div>
  {:else}
    <p class="empty">{t('tft.card.empty')}</p>
  {/if}
  <footer>{t('tft.card.footer')}</footer>
</div>

<style>
  :global(html.overlay),
  :global(html.overlay body) {
    background: transparent !important;
  }
  .panel {
    height: 100vh;
    display: flex;
    flex-direction: column;
    background: color-mix(in srgb, var(--bg) var(--overlay-alpha), transparent);
    border: 1px solid var(--seam-strong);
    border-radius: var(--r-lg);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 5px 4px 5px 10px;
    color: var(--text-2);
    border-bottom: 1px solid var(--seam);
    cursor: move;
    flex: none;
  }
  .ttl {
    flex: 1;
    min-width: 0;
    display: grid;
    line-height: 1.25;
  }
  .ttl b {
    font: 600 13px var(--font-score);
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ttl small {
    font-size: 10.5px;
    color: var(--text-3);
  }
  .x {
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border-radius: var(--r-sm);
    color: var(--text-3);
  }
  .x:hover {
    background: var(--panel-2);
    color: var(--text);
  }
  .tabs {
    padding: 8px 10px 0;
    flex: none;
  }
  .body {
    padding: 10px;
    overflow-y: auto;
    scrollbar-width: thin;
    min-height: 0;
    flex: 1 1 auto;
  }
  .bi {
    display: grid;
    gap: 8px;
  }
  .bi :global(.tft-h) {
    margin: 4px 0 0;
  }
  .units {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 5px;
  }
  .cell {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    min-width: 48px;
    padding: 2px 2px 3px;
    border-radius: var(--r-md);
  }
  .cell.carry {
    background: color-mix(in oklab, var(--you) 14%, transparent);
    box-shadow: inset 0 0 0 1px var(--you);
  }
  .cell em {
    font: 700 9px var(--font-score);
    font-style: normal;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--you);
  }
  .cell em.as {
    color: var(--text-3);
  }
  .hex {
    display: flex;
    justify-content: center;
    overflow: hidden;
  }
  .holder {
    display: grid;
    gap: 5px;
    padding: 7px 8px;
    background: var(--bg-sunk);
    border-radius: var(--r-md);
  }
  .who {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
  }
  .who small {
    margin-left: auto;
    color: var(--you);
    font: 700 10px var(--font-score);
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12.5px;
  }
  .item .nm {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rec {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--text-3);
  }
  .rec i {
    font-style: normal;
    font-size: 11px;
  }
  .comps {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .comp {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px 2px 2px;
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
  .steps {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .step {
    display: grid;
    grid-template-columns: 34px minmax(0, 1fr);
    gap: 1px 8px;
    padding: 4px 8px;
    border-left: 3px solid var(--c, var(--seam-strong));
    background: var(--bg-sunk);
    border-radius: var(--r-sm);
  }
  .step.level {
    --c: var(--you);
  }
  .step.roll {
    --c: var(--objective);
  }
  .step.slowroll {
    --c: color-mix(in oklab, var(--objective) 60%, var(--win));
  }
  .step.hold {
    --c: var(--text-3);
  }
  .step.pivot {
    --c: var(--warn);
  }
  .st {
    font: 700 12px var(--font-score);
    font-variant-numeric: tabular-nums;
  }
  .act {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: var(--c);
  }
  .lv {
    color: var(--text);
    font-family: var(--font-score);
  }
  .nt {
    grid-column: 2;
    color: var(--text-2);
    font-size: 11.5px;
    line-height: 1.35;
  }
  .early {
    display: grid;
    grid-template-columns: 34px minmax(0, 1fr);
    gap: 8px;
    align-items: center;
  }
  .us {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .tips {
    display: grid;
    gap: 4px;
    margin: 0;
    padding-left: 16px;
    font-size: 12px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .empty {
    padding: 14px 10px;
    color: var(--text-3);
    font-size: 12.5px;
  }
  footer {
    flex: none;
    padding: 6px 10px 7px;
    border-top: 1px solid var(--seam);
    color: var(--text-3);
    font-size: 10.5px;
    line-height: 1.35;
  }
</style>
