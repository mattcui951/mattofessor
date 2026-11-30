<script lang="ts">
  /**
   * Writes a champion's Hextech ARAM builds (admin): one or more sets (lethality, crit, tank...),
   * each with starters, boots to choose from, the items in buying order (each step a few
   * choices, best first) and situational items. Items come from a list like the game's shop
   * (boots apart, the shop's classes, stat filters, a search that knows nicknames, pinyin and
   * stat names), by click or drag. A new build starts from `seed` (what the Builds page shows).
   * A set can be saved as a template ("坦克通用") and a template added to other champions, as a
   * set that follows it (changing when it does) or as their own copy (src/lib/templates.ts).
   */
  import Icon from './Icon.svelte';
  import Img from './Img.svelte';
  import Popover from './Popover.svelte';
  import Segmented from './Segmented.svelte';
  import TemplateChampions from './TemplateChampions.svelte';
  import { untrack } from 'svelte';
  import { tip } from '../lib/hover.svelte';
  import { itemTip } from '../lib/tips.svelte';
  import { hasStat, isBootsItem, rank, STATS, terms, type StatKey } from '../lib/itemFilter';
  import { champ, dd, ITEM_CLASSES, itemIcon, itemName } from '../lib/dd.svelte';
  import { t } from '../lib/i18n.svelte';
  import { content, editContent } from '../lib/content.svelte';
  import { errorText, toast } from '../lib/state.svelte';
  import { coreLine, emptySet, setName, setsOf, STEPS, STYLES } from '../lib/buildSets';
  import { followSet, linkedChampions, preview, sameSet } from '../lib/templates';
  import type { BuildSet, BuildTemplate, Item, ItemClass, MayhemBuild } from '../lib/types';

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
  // Filled when a champion opens, not again when the content changes (a template saved meanwhile
  // would drop the edits).
  $effect(() => {
    championId;
    untrack(() => {
      const from = build ? setsOf($state.snapshot(build) as MayhemBuild, isBoots) : seed ? [$state.snapshot(seed) as BuildSet] : [emptySet()];
      sets = from.map((s) => padded(structuredClone(s)));
      cur = 0;
    });
  });
  // A suggestion that arrives after opening fills a new build nothing was put in yet.
  $effect(() => {
    const s = seed;
    untrack(() => {
      if (s && !build && sets.length === 1 && isEmpty(sets[0]) && !sets[0].name) sets = [padded(structuredClone($state.snapshot(s) as BuildSet))];
    });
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

  // Boots, then the shop's classes, starting on the champion's own (an item can be in several).
  type Tab = 'all' | 'boots' | ItemClass;
  let tab = $state<Tab>('all');
  $effect(() => {
    const own = champ(championId)?.tags.find((c) => (ITEM_CLASSES as string[]).includes(c));
    tab = (own as ItemClass | undefined) ?? 'all';
  });
  const classOf = (it: Item): ItemClass[] => (it.classes?.length ? (it.classes as ItemClass[]) : ['Other']);
  let target = $state<Key>('i0');
  let query = $state('');
  let saving = $state(false);
  let searchBox = $state<HTMLInputElement>();
  /** The stat filters on: an item needs every one. */
  let stats = $state<StatKey[]>([]);
  const statName = (k: StatKey) => t(`stat.${k}`);
  /** What a search finds a stat or the boots by: the name and the other words players use. */
  const statWords = (k: StatKey) => `${statName(k)} ${t(`statWords.${k}`)}`;

  // Choosing the boots row shows the boots; leaving it goes back to the list it came from.
  let before: Tab = 'all';
  $effect(() => {
    const boots = target === 'boots';
    untrack(() => {
      if (boots && tab !== 'boots') [before, tab] = [tab, 'boots'];
      else if (!boots && tab === 'boots') tab = before;
    });
  });

  type Found = { id: number; rank: number } & Item;
  /** Items sold in Hextech ARAM (`aram`, its own ids only), one per name. */
  const sold = $derived.by(() => {
    const byName = new Map<string, { id: number } & Item>();
    for (const [id, it] of Object.entries(dd.data?.items ?? {})) {
      if (!it.aram || it.gold <= 0) continue;
      const seen = byName.get(it.name);
      if (!seen || Number(id) < seen.id) byName.set(it.name, { id: Number(id), ...it });
    }
    return [...byName.values()];
  });
  /** A search or a stat filter looks through every item, as in the game's shop (the tabs wait). */
  const wide = $derived(Boolean(query.trim()) || stats.length > 0);
  /** What the list shows, best match first, then the dearest. */
  const found = $derived.by((): Found[] => {
    const words = terms(query);
    const out: Found[] = [];
    for (const it of sold) {
      if (stats.some((k) => !hasStat(it, k))) continue;
      if (!wide && tab === 'boots' && !isBootsItem(it)) continue;
      if (!wide && tab !== 'all' && tab !== 'boots' && !classOf(it).includes(tab)) continue;
      const r = rank(it, words, statWords, `${t('builds.boots')} ${t('mayhem.bootsWords')}`);
      if (r !== null) out.push({ ...it, rank: r });
    }
    return out.sort((a, b) => a.rank - b.rank || b.gold - a.gold);
  });
  /** In groups like the shop's: boots, finished items, the rest (components, starters...). */
  const groups = $derived(
    [
      { key: 'boots', label: t('builds.boots'), items: found.filter((it) => isBootsItem(it)) },
      { key: 'done', label: t('mayhem.finished'), items: found.filter((it) => !isBootsItem(it) && it.aramLegendary) },
      { key: 'rest', label: t('mayhem.components'), items: found.filter((it) => !isBootsItem(it) && !it.aramLegendary) },
    ].filter((g) => g.items.length),
  );
  function toggleStat(k: StatKey) {
    stats = stats.includes(k) ? stats.filter((x) => x !== k) : [...stats, k];
  }
  /** A stat filter's hover card: its name and how many of the items it would leave. */
  function statTip(k: StatKey) {
    const left = sold.filter((it) => hasStat(it, k) && stats.every((x) => x === k || hasStat(it, x)));
    const fin = left.filter((it) => it.aramLegendary || isBootsItem(it));
    return {
      icon: `/stats/${STATS.find((x) => x.key === k)?.icon}.png`,
      title: statName(k),
      sub: t('mayhem.statCount', left.length),
      stats: [],
      note: (fin.length ? fin : left).slice(0, 12).map((it) => it.name).join(' · '),
    };
  }
  function clearSearch() {
    query = '';
    searchBox?.focus();
  }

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
    sets.push({ ...structuredClone($state.snapshot(set) as BuildSet), name: '', template: '' });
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
  const isEmpty = (s: BuildSet) => !s.starters.length && !s.boots.length && !s.items.some((x) => x.length);

  // Templates: saved, changed and given to champions at once (published like a build), added to
  // this build as a set that follows one or as a copy.
  const templates = $derived(content.data.templates ?? []);
  const tplOf = (s: BuildSet) => (s.template ? templates.find((x) => x.id === s.template) : undefined);
  const tpl = $derived(tplOf(set));
  const tplEdited = $derived(Boolean(tpl && !sameSet(set, tpl.set)));
  const usedBy = (id: string) => linkedChampions(content.data, id).length;
  /** The champions a template change reaches: the ones following it, and this one. */
  const reach = (id: string) => new Set([...linkedChampions(content.data, id), championId]).size;
  const snap = (tp: BuildTemplate) => $state.snapshot(tp) as BuildTemplate;
  let saveOpen = $state(false);
  let useOpen = $state(false);
  let title = $state('');
  let tplQuery = $state('');
  let removing = $state<string | null>(null);
  let managing = $state<BuildTemplate | null>(null);
  let tplBusy = $state(false);
  const titled = $derived(templates.find((x) => x.title === title.trim()));
  const listed = $derived(tplQuery.trim() ? templates.filter((x) => x.title.toLowerCase().includes(tplQuery.trim().toLowerCase())) : templates);
  $effect(() => {
    if (saveOpen) title = untrack(() => tpl?.title ?? (set.name ? setName(set.name, t, '') : ''));
  });
  $effect(() => {
    if (!useOpen) {
      removing = null;
      tplQuery = '';
    }
  });

  /** Saves the set as a template: a new one, or `id`'s (changing every set that follows it). The set then follows it. */
  async function saveTemplate(id: string, name: string): Promise<boolean> {
    if (!name || isEmpty(set)) return false;
    tplBusy = true;
    try {
      await editContent({ kind: 'saveTemplate', id, title: name, set: { ...($state.snapshot(set) as BuildSet), template: '' } });
      const saved = (content.data.templates ?? []).find((x) => x.title === name);
      if (saved) set.template = saved.id;
      toast(t('mayhem.templateSaved', name), 'good');
      return true;
    } catch (e) {
      toast(errorText(e), 'error');
      return false;
    } finally {
      tplBusy = false;
    }
  }
  async function saveAs(close: () => void) {
    if (await saveTemplate(titled?.id ?? '', title.trim())) close();
  }
  /** This set's changes go into its template, and so to every champion following it. */
  function updateTemplate() {
    if (tpl) saveTemplate(tpl.id, tpl.title);
  }
  /** Back to the template's set. */
  function revert() {
    if (tpl) sets[cur] = padded(followSet(snap(tpl)));
  }

  /**
   * Adds a template, following it (`link`) or as this champion's own copy: into the set on
   * show when it is empty, else as one more set.
   */
  function useTemplate(tp: BuildTemplate, link: boolean, close: () => void) {
    const have = sets.findIndex((x) => x.template === tp.id);
    close();
    if (link && have >= 0) {
      cur = have;
      toast(t('mayhem.tplAlready', tp.title));
      return;
    }
    const copy = followSet(snap(tp));
    const s = padded(link ? copy : { ...copy, template: '' });
    if (isEmpty(set)) sets[cur] = s;
    else {
      sets.push(s);
      cur = sets.length - 1;
    }
    target = 'i0';
    toast(t(link ? 'mayhem.tplLinked' : 'mayhem.tplCopied', tp.title), 'good');
  }
  /** The first click asks, the second removes; the sets that followed it stay as their own. */
  async function removeTemplate(tp: BuildTemplate) {
    if (removing !== tp.id) {
      removing = tp.id;
      return;
    }
    removing = null;
    try {
      await editContent({ kind: 'deleteTemplate', id: tp.id });
      for (const x of sets) if (x.template === tp.id) x.template = '';
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
  /** After champions were given or taken a template: this champion's sets do the same. */
  function linked(tp: BuildTemplate, added: number[], removed: number[]) {
    managing = null;
    if (added.includes(championId) && !sets.some((x) => x.template === tp.id)) sets.push(padded(followSet(snap(tp))));
    if (removed.includes(championId)) {
      sets = sets.filter((x) => x.template !== tp.id);
      if (!sets.length) sets = [emptySet()];
      cur = Math.min(cur, sets.length - 1);
    }
  }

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
        {#if i === 0}<span class="star" title={t('mayhem.firstSet')}>★</span>{/if}{setName(s.name, t, untitled)}{#if tplOf(s)}<span class="linked" title={t('mayhem.tplFollows', tplOf(s)!.title)}><Icon name="link" size={12} /></span>{/if}
      </button>
    {/each}
    <button class="set add" onclick={addSet}>+ {t('mayhem.newSet')}</button>
    <span class="grow"></span>
    {#if cur > 0}<button class="btn sm ghost" onclick={firstSet}>★ {t('mayhem.makeFirst')}</button>{/if}
    <Popover bind:open={useOpen} width={440}>
      {#snippet anchor(toggle)}
        <button class="btn sm ghost" aria-expanded={useOpen} onclick={toggle}>{t('mayhem.useTemplate')}</button>
      {/snippet}
      {#snippet children(close)}
        <div class="tpl">
          <p class="dim">{t('mayhem.useTemplateHint')}</p>
          {#if templates.length > 6}
            <input class="field" bind:value={tplQuery} placeholder={t('mayhem.tplFilter')} spellcheck="false" autocomplete="off" />
          {/if}
          {#each listed as tp (tp.id)}
            <div class="tpl-row">
              <div class="tpl-info">
                <span class="tpl-name">{tp.title} <span class="dim n">{t('mayhem.tplUsedBy', usedBy(tp.id))}</span></span>
                <span class="tpl-items">
                  {#each preview(tp.set).slice(0, 7) as id, i (i)}<Img src={itemIcon(id)} size={22} title={itemName(id)} />{/each}
                </span>
              </div>
              <div class="tpl-acts">
                <button class="btn sm primary" title={t('mayhem.tplLinkHint')} onclick={() => useTemplate(tp, true, close)}>{t('mayhem.tplLink')}</button>
                <button class="btn sm ghost" title={t('mayhem.tplCopyHint')} onclick={() => useTemplate(tp, false, close)}>{t('mayhem.tplCopy')}</button>
                <button class="btn sm ghost" title={t('mayhem.tplChampsTitle', tp.title)} onclick={() => (close(), (managing = tp))}>{t('mayhem.tplChamps')}</button>
                <button class="tpl-del" class:ask={removing === tp.id} aria-label={t('mayhem.templateDelete')} title={t('mayhem.templateDelete')} onclick={() => removeTemplate(tp)}
                  >{removing === tp.id ? t('mayhem.templateConfirm') : '×'}</button
                >
              </div>
            </div>
          {:else}
            <p class="none">{templates.length ? t('mayhem.noItems') : t('mayhem.noTemplates')}</p>
          {/each}
        </div>
      {/snippet}
    </Popover>
    <Popover bind:open={saveOpen} width={320}>
      {#snippet anchor(toggle)}
        <button class="btn sm ghost" aria-expanded={saveOpen} disabled={isEmpty(set)} onclick={toggle}>{t('mayhem.saveTemplate')}</button>
      {/snippet}
      {#snippet children(close)}
        <form class="tpl" onsubmit={(e) => (e.preventDefault(), saveAs(close))}>
          <p class="dim">{t('mayhem.saveTemplateHint')}</p>
          <!-- svelte-ignore a11y_autofocus -->
          <input class="field" bind:value={title} placeholder={t('mayhem.templateTitle')} spellcheck="false" autocomplete="off" autofocus />
          {#if templates.length}
            <div class="tpl-titles">
              {#each templates as tp (tp.id)}
                <button type="button" class="style" class:on={tp.title === title.trim()} onclick={() => (title = tp.title)}>{tp.title}</button>
              {/each}
            </div>
          {/if}
          <button class="btn sm primary" disabled={!title.trim() || tplBusy}>{titled ? t('mayhem.templateReplace', reach(titled.id)) : t('mayhem.templateSave')}</button>
        </form>
      {/snippet}
    </Popover>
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

  {#if tpl}
    <div class="follow" class:edited={tplEdited}>
      <Icon name="link" size={14} />
      {#if tplEdited}
        <span>{t('mayhem.tplEdited', tpl.title)}</span>
        <span class="grow"></span>
        <button class="btn sm ghost" disabled={tplBusy} onclick={revert}>{t('mayhem.tplRevert')}</button>
        <button class="btn sm primary" disabled={tplBusy} onclick={updateTemplate}>{t('mayhem.tplUpdate', reach(tpl.id))}</button>
      {:else}
        <span>{t('mayhem.tplFollows', tpl.title)}</span>
        <span class="dim">{t('mayhem.tplUsedBy', reach(tpl.id))}</span>
        <span class="grow"></span>
        <button class="btn sm ghost" onclick={() => (managing = tpl ?? null)}>{t('mayhem.tplChamps')}</button>
        <button class="btn sm ghost" onclick={() => (set.template = '')}>{t('mayhem.tplDetach')}</button>
      {/if}
    </div>
  {/if}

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
    <!-- The shop's stat filters: hover names one, a click keeps the items that give it. -->
    <div class="stats" role="group" aria-label={t('mayhem.statFilters')}>
      {#each STATS as st (st.key)}
        <button class="stat" class:on={stats.includes(st.key)} aria-pressed={stats.includes(st.key)} aria-label={statName(st.key)} onclick={() => toggleStat(st.key)} use:tip={() => statTip(st.key)}>
          <img src="/stats/{st.icon}.png" alt="" width="20" height="20" draggable="false" />
        </button>
      {/each}
      {#if stats.length}
        <button class="stat clear" aria-label={t('mayhem.clearFilters')} title={t('mayhem.clearFilters')} onclick={() => (stats = [])}>×</button>
      {/if}
    </div>
    <div class="main">
      <div class="tabs">
        <Segmented
          label={t('mayhem.search')}
          value={wide ? 'all' : tab}
          disabled={wide}
          options={(['all', 'boots', ...ITEM_CLASSES] as Tab[]).map((c) => ({
            value: c,
            label: c === 'all' ? t('meta.allClasses') : c === 'boots' ? t('builds.boots') : t(`itemClass.${c}`),
          }))}
          onchange={(v) => (tab = v)}
        />
      </div>
      <div class="search">
        <Icon name="search" size={15} />
        <span class="box">
          <input
            bind:this={searchBox}
            class="field"
            bind:value={query}
            placeholder={t('mayhem.searchHint')}
            spellcheck="false"
            autocomplete="off"
            onkeydown={(e) => e.key === 'Escape' && query && (e.preventDefault(), (query = ''))}
          />
          {#if query}<button class="x" aria-label={t('mayhem.clearSearch')} title={t('mayhem.clearSearch')} onclick={clearSearch}>×</button>{/if}
        </span>
        <span class="dim to">{t('mayhem.addTo')} <b>{rows.find((r) => r.key === target)?.label}</b></span>
      </div>
      {#if stats.length}
        <div class="on-filters">
          {#each stats as k (k)}
            <button class="filter" onclick={() => toggleStat(k)}>{statName(k)} ×</button>
          {/each}
        </div>
      {/if}
      <div class="results">
        {#each groups as g (g.key)}
          <div class="group">{g.label} <span>{g.items.length}</span></div>
          <div class="grid">
            {#each g.items as it (it.id)}
              <button
                class="res"
                class:done={it.aramLegendary || isBootsItem(it)}
                use:tip={() => (drag ? null : itemTip(it.id))}
                onclick={() => pick(it.id)}
                onpointerdown={(e) => grab(e, it.id, null)}
                ondragstart={(e) => e.preventDefault()}
              >
                <Img src={itemIcon(it.id)} size={32} />
                <span class="nm">{it.name}</span>
                <span class="gold num">{it.gold}</span>
              </button>
            {/each}
          </div>
        {:else}
          <p class="none nothing">{t('mayhem.noItems')}</p>
        {/each}
      </div>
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

{#if managing}
  {@const tp = managing}
  <TemplateChampions template={tp} onclose={(added, removed) => linked(tp, added, removed)} />
{/if}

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
  /* Templates. */
  .tpl {
    display: grid;
    gap: 8px;
    max-height: 420px;
    overflow-y: auto;
  }
  .tpl p {
    margin: 0;
    font-size: 12.5px;
  }
  .tpl .btn {
    justify-self: end;
  }
  .tpl-titles {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .tpl-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 4px 6px 8px;
    border-radius: var(--r-md);
  }
  .tpl-row:hover {
    background: var(--panel-2);
  }
  .tpl-info {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 5px;
  }
  .tpl-name {
    font-size: 13px;
    font-weight: 600;
    color: var(--text);
  }
  .tpl-name .n {
    margin-left: 4px;
    font-size: 11.5px;
    font-weight: 400;
  }
  .tpl-items {
    display: flex;
    gap: 3px;
  }
  .tpl-acts {
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .tpl .tpl-acts .btn {
    justify-self: auto;
  }
  .tpl-del {
    flex: none;
    min-width: 26px;
    height: 26px;
    padding: 0 6px;
    border-radius: var(--r-sm);
    font-size: 14px;
    color: var(--text-3);
  }
  .tpl-del:hover {
    color: var(--text);
    background: var(--panel-3);
  }
  .tpl-del.ask {
    font-size: 12px;
    font-weight: 600;
    color: var(--death);
    background: color-mix(in oklab, var(--death) 14%, transparent);
  }
  .linked {
    display: inline-flex;
    margin-left: 5px;
    vertical-align: -1px;
    color: var(--you);
  }
  /* The template the set follows, or that it was changed from it. */
  .follow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-radius: var(--r-md);
    font-size: 12.5px;
    color: var(--text-2);
    background: color-mix(in oklab, var(--you) 8%, var(--panel-2));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--you) 30%, transparent);
  }
  .follow :global(svg) {
    color: var(--you);
  }
  .follow.edited {
    background: color-mix(in oklab, var(--warn) 9%, var(--panel-2));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--warn) 40%, transparent);
  }
  .follow.edited :global(svg) {
    color: var(--warn);
  }
  .follow .grow {
    flex: 1;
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
    display: grid;
    grid-template-columns: auto 1fr;
    border: 1px solid var(--seam);
    border-radius: var(--r-md);
    overflow: hidden;
  }
  /* The stat filters, down the left like the game's shop. */
  .stats {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px 4px;
    background: var(--bg-sunk);
    border-right: 1px solid var(--seam);
  }
  .stat {
    width: 30px;
    height: 28px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: var(--r-sm);
    opacity: 0.6;
    transition: opacity 120ms, background 120ms;
  }
  .stat img {
    display: block;
  }
  .stat:hover {
    opacity: 1;
    background: var(--panel-2);
  }
  .stat.on {
    opacity: 1;
    background: color-mix(in oklab, var(--you) 18%, var(--panel-2));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--you) 65%, transparent);
  }
  .stat.clear {
    margin-top: 4px;
    opacity: 1;
    font-size: 16px;
    font-weight: 700;
    color: var(--text-3);
  }
  .stat.clear:hover {
    color: var(--text);
  }
  .main {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .tabs {
    padding: 8px 10px 0;
    overflow-x: auto;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    color: var(--text-3);
    border-bottom: 1px solid var(--seam);
  }
  .box {
    position: relative;
    flex: 1;
    display: flex;
  }
  .box .field {
    flex: 1;
    min-width: 0;
    padding-right: 30px;
  }
  /* Clears the search. */
  .x {
    position: absolute;
    right: 4px;
    top: 50%;
    transform: translateY(-50%);
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    font-size: 15px;
    font-weight: 700;
    line-height: 1;
    color: var(--text-3);
  }
  .x:hover {
    color: var(--text);
    background: var(--panel-3);
  }
  .to {
    flex: none;
  }
  .search b {
    color: var(--you);
  }
  .on-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 6px 10px 0;
  }
  .filter {
    padding: 2px 9px;
    border-radius: 999px;
    font-size: 12px;
    color: var(--you);
    background: color-mix(in oklab, var(--you) 12%, var(--panel-2));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--you) 50%, transparent);
  }
  /* As tall as the filters beside it, scrolling inside. */
  .results {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    padding: 2px 6px 6px;
  }
  .group {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 6px 4px 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-3);
    background: var(--panel);
  }
  .group span {
    font-weight: 500;
    opacity: 0.8;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: 2px;
  }
  .nothing {
    display: block;
    padding: 14px 6px;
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
  .res .nm {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .gold {
    flex: none;
    font-size: 11px;
    color: var(--text-3);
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
