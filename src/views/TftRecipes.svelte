<script lang="ts">
  /**
   * TFT item recipes: the component x component grid of completed items (and emblems) from the set
   * file. Hover or focus a cell for the item's name, recipe and, when the statistics are loaded, its
   * average place and play rate; a list view reads better in a narrow window.
   */
  import '../components/tft/tft.css';
  import Icon from '../components/Icon.svelte';
  import Segmented from '../components/Segmented.svelte';
  import TftIcon from '../components/tft/TftIcon.svelte';
  import TftToolFrame from '../components/tft/TftToolFrame.svelte';
  import { dec } from '../lib/format';
  import { t } from '../lib/i18n.svelte';
  import { app, go } from '../lib/state.svelte';
  import { ratePct } from '../lib/tft';
  import { kindLabel, label, savedPick, savePick } from '../lib/tft.svelte';
  import { tftPage } from '../lib/tft-page.svelte';
  import { recipeGrid, type RecipeCell } from '../lib/tft-tools';

  let { item: routeItem }: { item?: string } = $props();
  let chosen = $state<string | undefined>();
  const page = tftPage('tftRecipes', () => ({ patch: chosen }), { set: true, stats: true });
  function pickPatch(p: string) {
    chosen = p;
    savePick({ ...savedPick(), patch: p });
  }
  const set = $derived(page.set);
  const grid = $derived(recipeGrid(set?.data));
  const statOf = (id: string) => page.stats?.data?.items.find((i) => i.item === id);
  let view = $state<'grid' | 'list'>('grid');
  let hovered = $state<string | null>(null);
  let focused = $state<string | null>(null);
  const shown = $derived(hovered ?? focused ?? routeItem);
  const info = $derived.by(() => {
    if (!shown) return null;
    const it = set?.data?.items.find((i) => i.item === shown);
    return it ? { id: shown, kind: it.kind, recipe: it.recipe, stat: statOf(shown) } : null;
  });
  $effect(() => {
    if (page.patch) page.sync({ name: 'tftRecipes', item: routeItem });
  });
  function preview(id: string) {
    return {
      'aria-pressed': routeItem === id,
      onmouseenter: () => { hovered = id; focused = null; },
      onmouseleave: () => (hovered = null),
      onfocus: (e: FocusEvent) => {
        if ((e.currentTarget as HTMLElement).matches(':focus-visible')) {
          focused = id;
          hovered = null;
        }
      },
      onblur: () => (focused = null),
      onclick: () => {
        if (app.route.name === 'tftRecipes') app.route.item = routeItem === id ? undefined : id;
      },
    };
  }
  const list = $derived(
    grid.components.flatMap((a, r) => grid.components.slice(r).map((b, k) => ({ a, b, cell: grid.cells[r][r + k] as RecipeCell | null }))).filter((x): x is { a: string; b: string; cell: RecipeCell } => x.cell != null),
  );
  const openItem = (id: string) => go({ name: 'tftItems', patch: page.patch, tier: page.tier, item: id });
</script>

{#snippet card()}
  <div class="info" aria-live="polite">
    {#if info}
      <TftIcon kind="item" id={info.id} size={44} title="" />
      <div class="it">
        <b>{label('item', info.id)}</b>
        <small>{kindLabel(info.kind)}</small>
        {#if info.recipe}<span class="rc"><TftIcon kind="item" id={info.recipe[0]} size={22} /> + <TftIcon kind="item" id={info.recipe[1]} size={22} /><em>{label('item', info.recipe[0])} + {label('item', info.recipe[1])}</em></span>{/if}
      </div>
      {#if info.stat}
        <dl class="st">
          <div><dt>{t('tft.avgPlace')}</dt><dd class="num">{dec(info.stat.avgPlace, 2)}</dd></div>
          <div><dt>{t('tft.playShort')}</dt><dd class="num">{ratePct(info.stat.playRate)}%</dd></div>
          <div><dt>{t('tft.top4')}</dt><dd class="num">{ratePct(info.stat.top4)}%</dd></div>
        </dl>
      {:else}
        <p class="nostat">{page.stats?.data ? t('tft.rNoStat') : t('tft.rNoStats')}</p>
      {/if}
      <button class="btn sm" onclick={() => openItem(info.id)}><Icon name="open" size={14} />{t('tft.rOpenItem')}</button>
    {:else}
      <p class="nostat">{t('tft.rHint')}</p>
    {/if}
  </div>
{/snippet}

<TftToolFrame {page} title={t('tft.recipesTitle')} note={t('tft.recipesNote')} status={set?.status === 'ok' && set.data ? 'ok' : (set?.status ?? 'loading')} error={set?.error} {pickPatch}>
  {#snippet bar()}
    <Segmented label={t('tft.rView')} value={view} options={[{ value: 'grid', label: t('tft.rGrid') }, { value: 'list', label: t('tft.rList') }]} onchange={(v) => { view = v; hovered = focused = null; }} />
  {/snippet}
  <div class="wrap">
    {@render card()}
    {#if view === 'grid'}
      <div class="scrollx">
        <table class="rg" aria-label={t('tft.recipesTitle')}>
          <thead>
            <tr>
              <td></td>
              {#each grid.components as c (c)}<th scope="col" title={label('item', c)}><TftIcon kind="item" id={c} size={30} /></th>{/each}
            </tr>
          </thead>
          <tbody>
            {#each grid.components as r, ri (r)}
              <tr>
                <th scope="row" title={label('item', r)}><TftIcon kind="item" id={r} size={30} /></th>
                {#each grid.components as c, ci (c)}
                  {@const cell = grid.cells[ri][ci]}
                  <td>
                    {#if cell}
                      <button
                        class="cell"
                        class:emblem={cell.kind === 'emblem'}
                        class:pin={routeItem === cell.item}
                        aria-label={`${label('item', cell.item)} (${label('item', r)} + ${label('item', c)})`}
                        {...preview(cell.item)}
                      ><TftIcon kind="item" id={cell.item} size={32} title="" /></button>
                    {/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="tft-note">{t('tft.rEmblemNote')}</p>
    {:else}
      <ul class="rl">
        {#each list as x (x.cell.item)}
          {@const s = statOf(x.cell.item)}
          <li>
            <button class="row" class:pin={routeItem === x.cell.item} {...preview(x.cell.item)}>
              <TftIcon kind="item" id={x.cell.item} size={30} title="" />
              <span class="nm"><b>{label('item', x.cell.item)}</b><small>{kindLabel(x.cell.kind)}</small></span>
              <span class="parts"><TftIcon kind="item" id={x.a} size={22} /><span>+</span><TftIcon kind="item" id={x.b} size={22} /></span>
              <span class="num stat">{s ? dec(s.avgPlace, 2) : '-'}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</TftToolFrame>

<style>
  .wrap {
    display: grid;
    gap: 10px;
    padding-top: 12px;
    max-width: 1100px;
  }
  .info {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 16px;
    min-height: 68px;
    padding: 10px 14px;
    background: var(--panel-2);
    border-radius: var(--r-lg);
    box-shadow: 0 6px 12px -8px rgb(0 0 0 / 0.5);
  }
  .it {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .it b {
    font: 600 15px var(--font-score);
  }
  .it small,
  .rc em {
    color: var(--text-3);
    font-size: 12px;
    font-style: normal;
  }
  .rc {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-3);
  }
  .st {
    display: flex;
    gap: 14px;
    margin: 0 0 0 auto;
  }
  .st div {
    display: grid;
    gap: 1px;
    text-align: right;
  }
  .st dt {
    font: 600 10.5px var(--font-score);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-3);
  }
  .st dd {
    margin: 0;
    font-size: 15px;
  }
  .nostat {
    color: var(--text-3);
    font-size: 12.5px;
  }
  .scrollx {
    overflow-x: auto;
  }
  .rg {
    border-collapse: separate;
    border-spacing: 3px;
  }
  .rg th {
    padding: 2px;
    background: var(--panel);
    border-radius: var(--r-md);
    font-weight: 400;
  }
  .rg td {
    padding: 0;
    width: 46px;
    height: 46px;
    text-align: center;
    background: var(--bg-sunk);
    border-radius: var(--r-md);
  }
  .cell {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    min-width: 44px;
    min-height: 44px;
    border-radius: var(--r-md);
    transition: background 100ms;
  }
  .cell:hover {
    background: var(--panel-3);
  }
  .cell.emblem {
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--rar-prismatic) 60%, transparent);
  }
  .cell.pin {
    box-shadow: inset 0 0 0 2px var(--you);
  }
  .rl {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 6px 10px;
    border-radius: var(--r-lg);
    background: var(--panel);
    text-align: left;
    color: inherit;
  }
  .row:hover,
  .row.pin {
    background: var(--panel-2);
  }
  .row.pin {
    box-shadow: inset 0 0 0 1px var(--you);
  }
  .nm {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .nm b {
    font: 600 13px var(--font-score);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .nm small {
    color: var(--text-3);
    font-size: 11px;
  }
  .parts {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-3);
  }
  .stat {
    min-width: 36px;
    text-align: right;
    color: var(--win);
  }
</style>
