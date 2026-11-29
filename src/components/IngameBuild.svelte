<script lang="ts">
  /**
   * The in-game panel's item build for your champion in Hextech ARAM, beside the augment picks: the
   * hand-written build when there is one (a tab per set; its starters, boots, items in order with
   * each step's other choices, situational), else the statistics' starting items, boots, core
   * items in order and other picks. One labelled row each.
   */
  import { tick, untrack } from 'svelte';
  import ItemIcon from './ItemIcon.svelte';
  import { api } from '../lib/api';
  import { OPGG_TTL, show } from '../lib/cache';
  import { content } from '../lib/content.svelte';
  import { champ as champion, dd, itemName } from '../lib/dd.svelte';
  import { aramStarters, GUARDIANS_BLADE } from '../lib/starters';
  import { setName, setsOf } from '../lib/buildSets';
  import { t } from '../lib/i18n.svelte';
  import type { Build } from '../lib/types';

  let { championId }: { championId: number } = $props();

  let build = $state<Build | null>(null);
  let loaded = $state(false);
  // Only refetch when the id changes, not on every live update (see AugmentPicks).
  const champ = $derived(championId);

  $effect(() => {
    const id = champ;
    // New hand-written builds (the "content" event drops the kept builds): ask again, keeping
    // the rows on screen meanwhile.
    content.data;
    if (untrack(() => build?.championId) !== id) {
      build = null;
      loaded = false;
    }
    // The same key as the Builds page, so either one draws the other's answer at once.
    show(
      `build:${id}::aram`,
      OPGG_TTL,
      () => api.build(id, '', 'aram'),
      (b) => {
        if (id === championId) {
          build = b;
          loaded = true;
        }
      },
      () => {
        if (id === championId) loaded = true;
      },
    );
  });

  /** A row: its label, its steps (an item, then any it can be swapped for), their size, and
   *  whether they are bought in that order. */
  type Row = { label: string; slots: number[][]; size: number; order?: boolean; dim?: boolean };
  const each = (ids: number[]) => ids.map((id) => [id]);

  const sets = $derived(build?.mine ? setsOf(build.mine, (id) => Boolean(dd.data?.items[String(id)]?.boots)) : []);
  let cur = $state(0);
  $effect(() => {
    champ;
    cur = 0;
  });

  const rows = $derived.by((): Row[] => {
    if (!build) return [];
    const mine = sets[Math.min(cur, sets.length - 1)];
    const all: Row[] = mine
      ? [
          { label: t('mayhem.starters'), slots: each(mine.starters), size: 26 },
          { label: t('builds.boots'), slots: mine.boots.length ? [mine.boots] : [], size: 26 },
          { label: t('mayhem.order'), slots: mine.items, size: 30, order: true },
          { label: t('mayhem.situational'), slots: each(mine.situational), size: 26, dim: true },
        ]
      : [
          { label: t('builds.starters'), slots: each(aramStarters(build, champion(championId)?.tags ?? [], (id) => dd.data?.items[String(id)])), size: 26 },
          { label: t('builds.boots'), slots: each(build.boots.slice(0, 1).map((b) => b.value)), size: 26 },
          { label: t('builds.core'), slots: each(build.items.slice(0, build.core).map((i) => i.value)), size: 30, order: true },
          { label: t('builds.more'), slots: each(build.items.slice(build.core, build.core + 4).map((i) => i.value)), size: 26, dim: true },
        ];
    return all.filter((r) => r.slots.length);
  });

  /** The same three defensive items for every champion, shown when the band has room for them. */
  const DEFENSE = [
    { id: 3143, vs: 'builds.vsPhysical' }, // Randuin's Omen
    { id: 2504, vs: 'builds.vsMagic' }, // Kaenic Rookern
    { id: 3157, vs: 'builds.vsBoth' }, // Zhonya's Hourglass
  ];

  // The defensive column shows only when it and the rows fit side by side at their natural
  // widths (item names make that depend on the language and the build); otherwise it steps
  // aside rather than squeezing the rows or making the band taller.
  let el: HTMLElement;
  let mainEl: HTMLElement;
  let defEl: HTMLElement;
  let roomForDefense = $state(false);
  const GAP = 28;

  /** An element's width with nothing wrapped (a flex item's own flex would override it). */
  function natural(e: HTMLElement): number {
    const { width, flex } = e.style;
    e.style.flex = 'none';
    e.style.width = 'max-content';
    const n = e.getBoundingClientRect().width;
    e.style.width = width;
    e.style.flex = flex;
    return n;
  }

  function fit() {
    if (!el) return;
    const cs = getComputedStyle(el);
    const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const need = natural(mainEl) + GAP + natural(defEl);
    // A few pixels of slack before it shows, so a width right at the edge cannot flip it.
    roomForDefense = need <= room - (roomForDefense ? 0 : 8);
  }

  $effect(() => {
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  });
  // The rows' width changes with what they hold.
  $effect(() => {
    rows;
    loaded;
    tick().then(fit);
  });
</script>

<section class="build" bind:this={el} style:--gap="{GAP}px">
  <div class="main" bind:this={mainEl}>
    <div class="titles">
      <b class="title">{t('mayhem.short')}</b>
      {#if sets.length > 1}
        {#each sets as s, i (i)}
          <button class="set" class:on={i === cur} onclick={() => (cur = i)}>{setName(s.name, t, t('mayhem.untitled'))}</button>
        {/each}
      {/if}
    </div>
    {#if !loaded}
      <div class="rows" aria-busy="true" aria-label={t('common.loading')}>
        {#each Array(4) as _, i (i)}<span class="skel lbl"></span><span class="skel line"></span>{/each}
      </div>
    {:else if !rows.length}
      <p class="dim">{t('builds.none')}</p>
    {:else}
      <div class="rows">
        {#each rows as r (r.label)}
          <span class="k">{r.label}</span>
          <span class="v" class:alt={r.dim}>
            {#each r.slots as [id, ...alts], i (i)}
              {#if r.order && i}<span class="arrow">›</span>{/if}
              <span class="it" class:must={id === GUARDIANS_BLADE} title={itemName(id)}>
                <ItemIcon {id} size={r.size} /><span class="nm">{itemName(id)}</span>
                {#each alts as alt, j (j)}<span class="alt" title={itemName(alt)}><ItemIcon id={alt} size={18} /></span>{/each}
              </span>
            {/each}
          </span>
        {/each}
      </div>
    {/if}
  </div>
  <div class="def" class:off={!roomForDefense} bind:this={defEl} aria-hidden={!roomForDefense}>
    <b class="title">{t('builds.defense')}</b>
    <div class="dlist">
      {#each DEFENSE as d (d.id)}
        <span class="drow">
          <span class="it" title={itemName(d.id)}><ItemIcon id={d.id} size={26} /><span class="nm">{itemName(d.id)}</span></span>
          <span class="vs">{t(d.vs)}</span>
        </span>
      {/each}
    </div>
  </div>
</section>

<style>
  /* As tall as the augment columns beside it: the rows spread over that height. The defensive
     items take a column of their own on the right when the band is wide enough. */
  .build {
    position: relative;
    display: flex;
    gap: var(--gap);
    padding: 8px 14px 10px 16px;
    min-width: 0;
  }
  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .def {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-left: 20px;
    border-left: 1px solid var(--seam);
  }
  /* Spread like the rows beside it: the first item on the first row, the last on the last. */
  .dlist {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 6px;
  }
  .drow {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .vs {
    font-size: 11.5px;
    color: var(--text-3);
    white-space: nowrap;
  }
  /* Kept in the page, out of the flow, so it can still be measured. */
  .def.off {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
  }
  .title {
    line-height: 20px;
  }
  .titles {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  /* The hand-written build's sets: pick one to show. */
  .set {
    padding: 0 8px;
    border-radius: 999px;
    font-size: 11.5px;
    line-height: 20px;
    color: var(--text-3);
    background: var(--panel-2);
  }
  .set.on {
    color: var(--you);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--you) 55%, transparent);
  }
  /* A step's other choices, small after its pick (an outline sets them apart). */
  .alt {
    display: inline-flex;
    opacity: 0.85;
  }
  .alt:first-of-type {
    margin-left: 2px;
    padding-left: 6px;
    border-left: 1px solid var(--seam-strong);
  }
  .rows {
    flex: 1;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-content: space-between;
    align-items: center;
    gap: 6px 14px;
  }
  .k {
    font: 700 11.5px var(--font-score);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-3);
    white-space: nowrap;
  }
  .v {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 6px;
  }
  .alt {
    opacity: 0.8;
  }
  /* Icon and name, so the band's width holds what each item is without hovering. */
  .it {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 2px 10px 2px 2px;
    border-radius: var(--r-md);
    background: var(--panel-2);
  }
  /* Guardian's Blade for an AD fighter: always recommended, so it stands out. */
  .it.must {
    background: color-mix(in oklab, var(--you) 14%, var(--panel-2));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--you) 45%, transparent);
  }
  .nm {
    max-width: 9em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
  }
  .arrow {
    color: var(--text-3);
    font-size: 13px;
  }
  .dim {
    color: var(--text-3);
    font-size: 13px;
  }
  .skel.lbl {
    width: 56px;
    height: 12px;
  }
  .skel.line {
    width: 180px;
    height: 26px;
  }
</style>
