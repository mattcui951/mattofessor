<script lang="ts">
  /**
   * Writes a champion's Hextech ARAM builds (admin): one or more sets (lethality, crit, tank...),
   * each with starters, boots to choose from, the items in buying order (each step a few
   * choices, best first) and situational items. Items come from a searchable list sorted into
   * the shop's classes, by click or drag. A new build starts from `seed` (what the Builds page shows).
   */
  import Icon from './Icon.svelte';
  import Img from './Img.svelte';
  import Segmented from './Segmented.svelte';
  import { champ, dd, ITEM_CLASSES, itemIcon, itemName } from '../lib/dd.svelte';
  import { t } from '../lib/i18n.svelte';
  import { editContent } from '../lib/content.svelte';
  import { errorText, toast } from '../lib/state.svelte';
  import { coreLine, emptySet, setName, setsOf, STEPS, STYLES } from '../lib/buildSets';
  import type { BuildSet, Item, ItemClass, MayhemBuild } from '../lib/types';

  let {
    championId,
    build,
    seed = null,
    onclose,
  }: { championId: number; build: MayhemBuild | null; seed?: BuildSet | null; onclose: () => void } = $props();

  const isBoots = (id: number) => Boolean(dd.data?.items[String(id)]?.boots);
  /** At least `STEPS` item steps to fill. */
  function padded(s: BuildSet): BuildSet {
    const items = [...s.items.map((slot) => [...slot])];
    while (items.length < STEPS) items.push([]);
    return { ...s, items };
  }

  // Editable copies; the saved build changes only on Save.
  let sets = $state<BuildSet[]>([emptySet()]);
  let cur = $state(0);
  $effect(() => {
    championId;
    const from = build ? setsOf($state.snapshot(build) as MayhemBuild, isBoots) : seed ? [$state.snapshot(seed) as BuildSet] : [emptySet()];
    sets = from.map((s) => padded(structuredClone(s)));
    cur = 0;
  });
  const set = $derived(sets[Math.min(cur, sets.length - 1)]);
  const untitled = $derived(t('mayhem.untitled'));

  // A row is one of the set's lists: 'starters', 'boots', 'situational' or 'i<n>' (item step n).
  type Key = string;
  const ids = (k: Key): number[] => (k.startsWith('i') ? (set.items[Number(k.slice(1))] ?? []) : set[k as 'starters' | 'boots' | 'situational']);
  function put(k: Key, v: number[]) {
    if (k.startsWith('i')) set.items[Number(k.slice(1))] = v;
    else set[k as 'starters' | 'boots' | 'situational'] = v;
  }
  const rows = $derived([
    { key: 'starters', label: t('mayhem.starters'), choice: false },
    { key: 'boots', label: t('builds.boots'), choice: true },
    ...set.items.map((_, n) => ({ key: `i${n}`, label: t('mayhem.slot', n + 1), choice: true })),
    { key: 'situational', label: t('mayhem.situational'), choice: false },
  ]);

  // The shop's classes, starting on the champion's own (an item can be in several).
  type Tab = 'all' | ItemClass;
  let tab = $state<Tab>('all');
  $effect(() => {
    const own = champ(championId)?.tags.find((c) => (ITEM_CLASSES as string[]).includes(c));
    tab = (own as ItemClass | undefined) ?? 'all';
  });
  const classOf = (it: Item): ItemClass[] => (it.classes?.length ? (it.classes as ItemClass[]) : ['Other']);
  let target = $state<Key>('i0');
  let query = $state('');
  let saving = $state(false);

  /** Items sold in Hextech ARAM (`aram`, its own ids only): finished items and boots first, then by price. */
  const items = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const byName = new Map<string, { id: number } & Item>();
    for (const [id, it] of Object.entries(dd.data?.items ?? {})) {
      if (!it.aram || it.gold <= 0) continue;
      const seen = byName.get(it.name);
      if (!seen || Number(id) < seen.id) byName.set(it.name, { id: Number(id), ...it });
    }
    return [...byName.values()]
      .filter((it) => !q || it.name.toLowerCase().includes(q) || String(it.id) === q)
      .filter((it) => tab === 'all' || classOf(it).includes(tab))
      .sort((a, b) => Number(b.aramLegendary || b.boots) - Number(a.aramLegendary || a.boots) || b.gold - a.gold);
  });

  /** Adds to the selected row. Filling an empty item step moves on to the next, so clicking
   *  items in turn writes the order; a step that has one gets choices added. */
  function add(id: number) {
    const was = ids(target).length;
    put(target, [...ids(target), id]);
    const n = target.startsWith('i') ? Number(target.slice(1)) : -1;
    if (n >= 0 && !was && n + 1 < set.items.length && !set.items[n + 1].length) target = `i${n + 1}`;
  }
  function move(k: Key, i: number, by: number) {
    const a = [...ids(k)];
    const j = i + by;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    put(k, a);
  }
  function remove(k: Key, i: number) {
    put(
      k,
      ids(k).filter((_, x) => x !== i),
    );
  }

  // Sets: the first is the recommended one.
  function addSet() {
    sets.push(emptySet());
    cur = sets.length - 1;
    target = 'i0';
  }
  function copySet() {
    sets.push({ ...structuredClone($state.snapshot(set) as BuildSet), name: '' });
    cur = sets.length - 1;
  }
  function firstSet() {
    const [s] = sets.splice(cur, 1);
    sets.unshift(s);
    cur = 0;
  }
  function deleteSet() {
    sets.splice(cur, 1);
    if (!sets.length) sets.push(emptySet());
    cur = Math.max(0, cur - 1);
  }
  const custom = $derived(set.name.startsWith('@') ? '' : set.name);

  // Drag and drop with pointer events (the webview's own HTML drag is taken by the window's
  // file drop on Windows): an item from the list goes into any row at the pointer, a chip moves
  // within its row or to another. A press that does not move is still a click.
  type Drag = { id: number; from: Key | null; index: number; x: number; y: number; over: Key | null; at: number };
  let drag = $state<Drag | null>(null);
  let press: { id: number; from: Key | null; index: number; x: number; y: number } | null = null;
  let dragged = false;

  function grab(e: PointerEvent, id: number, from: Key | null, index = -1) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.acts')) return;
    press = { id, from, index, x: e.clientX, y: e.clientY };
    dragged = false;
    window.addEventListener('pointermove', follow);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  }

  function follow(e: PointerEvent) {
    if (!press) return;
    if (!drag) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5) return;
      drag = { ...press, over: null, at: 0 };
      dragged = true;
      document.documentElement.classList.add('dragging');
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    const row = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-list]');
    drag.over = row?.dataset.list ?? null;
    if (!row) return;
    // Before the first chip the pointer is above, or left of the middle of on its own line.
    const chips = [...row.querySelectorAll<HTMLElement>('[data-chip]')];
    let at = chips.length;
    for (let i = 0; i < chips.length; i++) {
      const r = chips[i].getBoundingClientRect();
      if (e.clientY < r.top || (e.clientY <= r.bottom && e.clientX < r.left + r.width / 2)) {
        at = i;
        break;
      }
    }
    drag.at = at;
  }

  function release() {
    window.removeEventListener('pointermove', follow);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
    document.documentElement.classList.remove('dragging');
    const d = drag;
    drag = null;
    press = null;
    if (d?.over) drop(d.id, d.from, d.index, d.over, d.at);
  }

  function drop(id: number, from: Key | null, index: number, to: Key, at: number) {
    if (from) {
      remove(from, index);
      if (from === to && at > index) at--;
    }
    const a = [...ids(to)];
    a.splice(at, 0, id);
    put(to, a);
    target = to;
  }

  /** A click on an item adds it, unless it ended a drag. */
  function pick(id: number) {
    if (dragged) {
      dragged = false;
      return;
    }
    add(id);
  }

  $effect(() => () => release());

  // Quick notes: lines added to the set's note with a click, in the app's language. The core
  // line names the steps' choices; the counters are the defensive column's items.
  const snippets = $derived.by(() => {
    const core = coreLine(set, itemName);
    return [
      { key: 'core', text: t('mayhem.snipCore', core), off: !core },
      { key: 'magic', text: t('mayhem.snipVsMagic', itemName(2504)), off: !itemName(2504) },
      { key: 'physical', text: t('mayhem.snipVsPhysical', itemName(3143)), off: !itemName(3143) },
    ];
  });
  function addNote(text: string) {
    const note = set.note.trimEnd();
    if (note.split('\n').includes(text)) return;
    set.note = note ? `${note}\n${text}` : text;
  }

  const filled = $derived(sets.some((s) => s.starters.length || s.boots.length || s.items.some((x) => x.length)));
  async function save(keep: boolean) {
    saving = true;
    try {
      // The flat lists are filled from the first set when it is saved (content.rs).
      const b: MayhemBuild = { starters: [], order: [], situational: [], note: '', updated: '', sets: $state.snapshot(sets) as BuildSet[] };
      await editContent({ kind: 'build', championId, build: keep ? b : null });
      toast(t('mayhem.saved'), 'good');
      onclose();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      saving = false;
    }
  }
</script>

{#snippet chip(k: Key, id: number, i: number)}
  <span class="chip" class:lifted={drag?.from === k && drag.index === i} data-chip role="listitem" onpointerdown={(e) => grab(e, id, k, i)} ondragstart={(e) => e.preventDefault()}>
    <Img src={itemIcon(id)} size={30} title={itemName(id)} />
    <span class="acts">
      <button aria-label={t('mayhem.earlier')} title={t('mayhem.earlier')} disabled={i === 0} onclick={() => move(k, i, -1)}>‹</button>
      <button aria-label={t('mayhem.remove')} title={t('mayhem.remove')} onclick={() => remove(k, i)}>×</button>
      <button aria-label={t('mayhem.later')} title={t('mayhem.later')} disabled={i === ids(k).length - 1} onclick={() => move(k, i, 1)}>›</button>
    </span>
  </span>
{/snippet}

<section class="card">
  <div class="head"><span class="label">{t('mayhem.edit')}</span><span class="dim">{t('mayhem.dragHint')}</span></div>

  <!-- The champion's sets; the first is recommended. -->
  <div class="sets" role="tablist" aria-label={t('mayhem.sets')}>
    {#each sets as s, i (i)}
      <button class="set" class:on={i === cur} role="tab" aria-selected={i === cur} onclick={() => (cur = i)}>
        {#if i === 0}<span class="star" title={t('mayhem.firstSet')}>★</span>{/if}{setName(s.name, t, untitled)}
      </button>
    {/each}
    <button class="set add" onclick={addSet}>+ {t('mayhem.newSet')}</button>
    <span class="grow"></span>
    {#if cur > 0}<button class="btn sm ghost" onclick={firstSet}>★ {t('mayhem.makeFirst')}</button>{/if}
    <button class="btn sm ghost" onclick={copySet}>{t('mayhem.copySet')}</button>
    {#if sets.length > 1}<button class="btn sm ghost danger" onclick={deleteSet}>{t('mayhem.deleteSet')}</button>{/if}
  </div>
  <div class="naming">
    <span class="dim">{t('mayhem.setName')}</span>
    {#each STYLES as st (st)}
      <button class="style" class:on={set.name === `@${st}`} onclick={() => (set.name = set.name === `@${st}` ? '' : `@${st}`)}>{t(`buildStyle.${st}`)}</button>
    {/each}
    <input class="field own" value={custom} placeholder={t('mayhem.customName')} oninput={(e) => (set.name = e.currentTarget.value)} spellcheck="false" />
  </div>

  <div class="rows">
    {#each rows as r (r.key)}
      <div class="list" class:on={target === r.key} class:over={drag?.over === r.key} data-list={r.key}>
        <button class="name" onclick={() => (target = r.key)} title={t('mayhem.addTo')}>
          <span class="radio"></span>{r.label}
        </button>
        <div class="chips">
          {#each ids(r.key) as id, i (i)}
            {#if drag?.over === r.key && drag.at === i}<span class="mark"></span>{/if}
            {#if r.choice && i}<span class="or">{t('mayhem.or')}</span>{/if}
            {@render chip(r.key, id, i)}
          {:else}
            <span class="none">{target === r.key || drag?.over === r.key ? t('mayhem.empty') : '-'}</span>
          {/each}
          {#if drag?.over === r.key && drag.at === ids(r.key).length && ids(r.key).length}<span class="mark"></span>{/if}
        </div>
      </div>
      {#if r.key === `i${set.items.length - 1}`}
        <button class="more" onclick={() => set.items.push([])}>+ {t('mayhem.addSlot')}</button>
      {/if}
    {/each}
  </div>

  <div class="pick">
    <div class="tabs">
      <Segmented
        label={t('mayhem.search')}
        value={tab}
        options={(['all', ...ITEM_CLASSES] as Tab[]).map((c) => ({ value: c, label: c === 'all' ? t('meta.allClasses') : t(`itemClass.${c}`) }))}
        onchange={(v) => (tab = v)}
      />
    </div>
    <div class="search">
      <Icon name="search" size={15} />
      <input class="field" bind:value={query} placeholder={t('mayhem.search')} spellcheck="false" />
      <span class="dim">{t('mayhem.addTo')} <b>{rows.find((r) => r.key === target)?.label}</b></span>
    </div>
    <div class="results">
      {#each items as it (it.id)}
        <button
          class="res"
          class:done={it.legendary || it.boots}
          title={`${it.name} · ${it.gold}`}
          onclick={() => pick(it.id)}
          onpointerdown={(e) => grab(e, it.id, null)}
          ondragstart={(e) => e.preventDefault()}
        >
          <Img src={itemIcon(it.id)} size={32} />
          <span>{it.name}</span>
        </button>
      {/each}
    </div>
  </div>

  <div class="notes">
    <div class="snips" role="group" aria-label={t('mayhem.snippets')}>
      <span class="dim">{t('mayhem.snippets')}</span>
      {#each snippets as s (s.key)}
        <button class="snip" disabled={s.off} title={s.text} onclick={() => addNote(s.text)}>+ {s.text}</button>
      {/each}
    </div>
    <textarea class="field note" rows="3" bind:value={set.note} placeholder={t('mayhem.note')}></textarea>
  </div>
  <div class="buttons">
    {#if build}<button class="btn sm ghost danger" disabled={saving} onclick={() => save(false)}>{t('mayhem.delete')}</button>{/if}
    <span class="grow"></span>
    <button class="btn sm ghost" disabled={saving} onclick={onclose}>{t('mayhem.cancel')}</button>
    <button class="btn sm primary" disabled={saving || !filled} onclick={() => save(true)}>{t('mayhem.save')}</button>
  </div>
</section>

{#if drag}
  <div class="carry" style:left="{drag.x}px" style:top="{drag.y}px" aria-hidden="true">
    <Img src={itemIcon(drag.id)} size={34} />
  </div>
{/if}

<style>
  .card {
    background: var(--panel);
    border: 1px solid color-mix(in oklab, var(--you) 45%, var(--seam));
    border-radius: var(--r-lg);
    padding: 14px 16px;
    display: grid;
    gap: 10px;
  }
  .tabs {
    padding: 8px 10px 0;
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: 12px;
  }
  .label {
    font-family: var(--font-score);
    font-size: 11.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--you);
  }
  /* Set tabs. */
  .sets {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--seam);
  }
  .set {
    padding: 5px 12px;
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
  .set.add {
    color: var(--text-3);
    background: none;
    outline: 1px dashed var(--seam-strong);
    outline-offset: -1px;
  }
  .star {
    margin-right: 4px;
    color: var(--you);
  }
  .naming {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .style {
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 12.5px;
    color: var(--text-2);
    background: var(--panel-2);
    box-shadow: inset 0 0 0 1px var(--seam);
  }
  .style:hover {
    color: var(--text);
  }
  .style.on {
    color: var(--you);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--you) 60%, transparent);
    background: color-mix(in oklab, var(--you) 12%, var(--panel-2));
  }
  .own {
    width: 160px;
    height: 28px;
    font-size: 12.5px;
  }
  .rows {
    display: grid;
    gap: 2px;
  }
  .list {
    display: grid;
    grid-template-columns: 110px 1fr;
    align-items: center;
    gap: 10px;
    padding: 4px 8px;
    border-radius: var(--r-md);
  }
  .list.on {
    background: var(--panel-2);
  }
  .list.over {
    background: color-mix(in oklab, var(--you) 10%, var(--panel-2));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--you) 40%, transparent);
  }
  .name {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-2);
    text-align: left;
  }
  .list.on .name {
    color: var(--you);
  }
  .radio {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid var(--seam-strong);
  }
  .list.on .radio {
    border-color: var(--you);
    background: radial-gradient(var(--you) 0 40%, transparent 45%);
  }
  .more {
    justify-self: start;
    margin: 2px 0 4px 8px;
    font-size: 12.5px;
    color: var(--text-3);
  }
  .more:hover {
    color: var(--you);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-height: 40px;
    align-items: center;
  }
  .chip {
    position: relative;
    display: grid;
    justify-items: center;
    padding: 4px 4px 2px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
  }
  .chip,
  .res {
    cursor: grab;
    touch-action: none;
  }
  .chip.lifted {
    opacity: 0.3;
  }
  /* Between a step's choices: the first is the pick, the others swap in. */
  .or {
    font-size: 11px;
    font-weight: 700;
    color: var(--text-3);
  }
  /* Where the dragged item lands. */
  .mark {
    width: 3px;
    height: 44px;
    border-radius: 2px;
    background: var(--you);
  }
  .carry {
    position: fixed;
    z-index: 1000;
    pointer-events: none;
    /* Above the pointer, so the landing mark under it stays in sight. */
    transform: translate(-50%, calc(-100% - 10px)) rotate(-4deg);
    padding: 3px;
    border-radius: var(--r-md);
    background: var(--panel-3);
    box-shadow: 0 8px 22px rgb(0 0 0 / 0.45), 0 0 0 1px color-mix(in oklab, var(--you) 60%, transparent);
  }
  :global(html.dragging),
  :global(html.dragging *) {
    cursor: grabbing !important;
    user-select: none !important;
  }
  .acts {
    display: flex;
  }
  .acts button {
    width: 18px;
    height: 18px;
    display: grid;
    place-items: center;
    font-size: 15px;
    font-weight: 700;
    line-height: 1;
    color: var(--text-2);
    border-radius: 3px;
  }
  .acts button:hover:not(:disabled) {
    color: var(--text);
    background: var(--panel-3);
  }
  .acts button:disabled {
    opacity: 0.25;
  }
  /* Not `.empty`: that is the app-wide empty state (a tall padded block). */
  .none {
    font-size: 12.5px;
    color: var(--text-3);
  }
  .pick {
    border: 1px solid var(--seam);
    border-radius: var(--r-md);
    overflow: hidden;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    color: var(--text-3);
    border-bottom: 1px solid var(--seam);
  }
  .search .field {
    flex: 1;
  }
  .search b {
    color: var(--you);
  }
  .results {
    max-height: 260px;
    overflow-y: auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 2px;
    padding: 6px;
  }
  .res {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 6px;
    border-radius: var(--r-sm);
    font-size: 12.5px;
    color: var(--text-2);
    text-align: left;
    min-width: 0;
  }
  .res span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .res.done {
    color: var(--text);
  }
  .res:hover {
    background: var(--panel-2);
  }
  .notes {
    display: grid;
    gap: 6px;
  }
  .snips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .snip {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 12.5px;
    color: var(--text-2);
    background: var(--panel-2);
    box-shadow: inset 0 0 0 1px var(--seam);
  }
  .snip:hover:not(:disabled) {
    color: var(--text);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--you) 55%, transparent);
  }
  .snip:disabled {
    opacity: 0.4;
  }
  .note {
    height: auto;
    padding: 8px 10px;
    resize: vertical;
    font: inherit;
    font-size: 13px;
  }
  .buttons {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .grow {
    flex: 1;
  }
  .danger {
    color: var(--death);
  }
  .dim {
    font-size: 12px;
  }
</style>
