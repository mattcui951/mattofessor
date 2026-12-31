<script lang="ts">
  /**
   * The Team Builder: a 4 x 7 board, a searchable pool of units, items and augments, the traits the
   * board reaches, saved boards and share codes. Everything works by click as well as by drag: pick a
   * hex (or leave none picked), then a unit; pick a unit on the board, then another hex to move or swap.
   * Boards are kept in this app (`tft-boards-v1`), a share code carries one to anywhere.
   */
  import Icon from '../Icon.svelte';
  import Segmented from '../Segmented.svelte';
  import Select from '../Select.svelte';
  import HexBoard, { type HexCell } from './HexBoard.svelte';
  import TftChips from './TftChips.svelte';
  import TftIcon from './TftIcon.svelte';
  import TftTraitChip from './TftTraitChip.svelte';
  import TftUnit from './TftUnit.svelte';
  import { t } from '../../lib/i18n.svelte';
  import { app, toast } from '../../lib/state.svelte';
  import { COST_COLOR, type TftItemKind, type TftSet } from '../../lib/tft';
  import { kindLabel, label } from '../../lib/tft.svelte';
  import { AUGMENT_TIERS, type AugmentTier } from '../../lib/tft-stats';
  import {
    addItem, asTrait, boardGold, BUILDER_KINDS, decodeBoard, emptyBoard, encodeBoard, freeHex, knownOf, MAX_AUGMENTS, MAX_ITEMS, moveUnit, pickItems, pickUnits, placeUnit, removeAt, removeItem,
    setStar, toggleAugment, toneOf, unitAt, countTraits, type Board, type Star,
  } from '../../lib/tft-tools';
  import { deleteBoard, draft, linkedDrafts, saved, saveBoard, updateBoard } from '../../lib/tft-tools.svelte';
  import { day } from '../../lib/format';

  let { set, code: routeCode }: { set: TftSet; code?: string } = $props();

  type Hex = { row: number; col: number };
  const known = $derived(knownOf(set));
  const costOfUnit = (u: string) => set.units.find((x) => x.unit === u)?.cost ?? 0;
  const route = app.route;

  // ---- the board ---------------------------------------------------------------------
  let loadedId = $state<string | null>(null);
  let notice = $state<{ tone: 'info' | 'warn'; text: string } | null>(null);
  let board = $state<Board>(start());
  let sel = $state<Hex | null>(null);
  let level = $state(8);
  let hexWidth = $state(66);
  let resizeFrame = 0;
  $effect(() => () => cancelAnimationFrame(resizeFrame));

  function resizeStage(width: number) {
    cancelAnimationFrame(resizeFrame);
    const next = Math.min(66, Math.floor(width / 7.5));
    if (next !== hexWidth) resizeFrame = requestAnimationFrame(() => (hexWidth = next));
  }
  // svelte-ignore state_referenced_locally
  let lastRoute = routeCode;

  function start(): Board {
    const previous = linkedDrafts.get(route);
    // svelte-ignore state_referenced_locally
    if (routeCode && previous?.board.set !== set.set) {
      const r = decodeBoard(routeCode, knownOf(set), set.set);
      if (r.ok) {
        report(r);
        return r.board;
      }
      notice = { tone: 'warn', text: t(`tft.bCode.${r.error}`) };
    }
    const resume = previous?.board.set === set.set ? previous : draft;
    if (resume.board?.set === set.set) {
      loadedId = saved.boards.some((b) => b.id === resume.id) ? resume.id : null;
      return structuredClone($state.snapshot(resume.board));
    }
    return emptyBoard(set.set);
  }
  function report(r: Extract<ReturnType<typeof decodeBoard>, { ok: true }>) {
    const parts: string[] = [t('tft.bImported', r.board.units.length)];
    if (r.otherSet) parts.push(t('tft.bOtherSet', r.board.set, set.set));
    if (r.dropped.length) parts.push(t('tft.bDropped', r.dropped.length, [...new Set(r.dropped)].slice(0, 8).join(', ')));
    notice = { tone: r.otherSet || r.dropped.length ? 'warn' : 'info', text: parts.join(' ') };
  }
  // A link to another board while the page is open loads it.
  $effect(() => {
    const c = routeCode;
    if (c === lastRoute) return;
    lastRoute = c;
    if (!c) return;
    const r = decodeBoard(c, known, set.set);
    if (r.ok) {
      board = r.board;
      sel = null;
      loadedId = null;
      report(r);
    } else notice = { tone: 'warn', text: t(`tft.bCode.${r.error}`) };
  });
  // Keep the board for Back, and in the address so a reload comes back to it.
  $effect(() => {
    const snapshot = $state.snapshot(board);
    draft.board = snapshot;
    draft.id = loadedId;
    if (route.name === 'tftBuilder' && route.code) linkedDrafts.set(route, { patch: set.patch, board: snapshot, id: loadedId });
    try {
      if (app.route.name === 'tftBuilder') history.replaceState(null, '', board.units.length || board.augments.length ? `#/tft/builder/${encodeURIComponent(code)}` : '#/tft/builder');
    } catch {
      /* no address to keep */
    }
  });

  const code = $derived(encodeBoard(board));
  const cells = $derived<HexCell[]>(
    board.units.map((u) => ({
      row: u.row,
      col: u.col,
      unit: u.unit,
      star: u.star,
      items: u.items,
      title: `${label('unit', u.unit)}${u.star > 1 ? ` ${'★'.repeat(u.star)}` : ''}${u.items.length ? ` - ${u.items.map((i) => label('item', i)).join(', ')}` : ''}`,
    })),
  );
  const cur = $derived(sel ? unitAt(board, sel.row, sel.col) : undefined);
  const traits = $derived(countTraits(board.units, set));
  const gold = $derived(boardGold(board, costOfUnit));
  const over = $derived(board.units.length > level);

  function commit(next: Board | null, full = '') {
    if (!next) {
      if (full) toast(full);
      return false;
    }
    board = next;
    return true;
  }

  function pickHex(h: Hex) {
    if (sel && sel.row === h.row && sel.col === h.col) sel = null;
    else if (sel && unitAt(board, sel.row, sel.col)) {
      commit(moveUnit(board, sel, h));
      sel = h;
    } else sel = h;
  }
  function removeHex(h: Hex) {
    commit(removeAt(board, h.row, h.col));
    if (sel?.row === h.row && sel?.col === h.col) sel = null;
  }
  /** A unit from the pool: on the picked empty hex, else on the first free one. */
  function addUnit(id: string, at?: Hex) {
    const target = at ?? (sel && !unitAt(board, sel.row, sel.col) ? sel : freeHex(board));
    if (!target) return toast(t('tft.bFull'));
    const base = at && unitAt(board, at.row, at.col) ? removeAt(board, at.row, at.col) : board;
    if (commit(placeUnit(base, id, target), t('tft.bFull'))) sel = target;
  }
  function giveItem(id: string, at?: Hex) {
    const h = at ?? sel;
    if (!h || !unitAt(board, h.row, h.col)) return toast(t('tft.bPickUnit'));
    if (commit(addItem(board, h.row, h.col, id), t('tft.bItemsFull', MAX_ITEMS))) sel = h;
  }
  function pickAugment(id: string) {
    commit(toggleAugment(board, id), t('tft.bAugmentsFull', MAX_AUGMENTS));
  }
  function clearBoard() {
    board = emptyBoard(set.set);
    sel = null;
    loadedId = null;
    notice = null;
  }

  // ---- drag ---------------------------------------------------------------------------
  let drag: { kind: 'unit' | 'item' | 'augment'; id: string } | { kind: 'hex'; row: number; col: number } | null = null;
  function dragTile(e: DragEvent, kind: 'unit' | 'item', id: string) {
    drag = { kind, id };
    e.dataTransfer?.setData('text/plain', id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
  }
  function dropOn(h: Hex) {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.kind === 'hex') {
      commit(moveUnit(board, d, h));
      sel = h;
    } else if (d.kind === 'unit') addUnit(d.id, h);
    else if (d.kind === 'item') giveItem(d.id, h);
  }
  function dragEnded(outside: boolean) {
    const d = drag;
    drag = null;
    if (outside && d?.kind === 'hex') removeHex(d);
  }

  // ---- the pool ------------------------------------------------------------------------
  type Tab = 'units' | 'items' | 'augments';
  let tab = $state<Tab>('units');
  let query = $state('');
  let costs = $state<number[]>([]);
  let trait = $state<string | null>(null);
  let kind = $state<TftItemKind>('item');
  let tiers = $state<AugmentTier[]>([]);

  const allCosts = $derived([...new Set(set.units.map((u) => u.cost))].sort((a, b) => a - b));
  const traitOptions = $derived([
    { value: '', label: t('tft.bAnyTrait') },
    ...set.traits
      .filter((x) => !x.trait.endsWith('_UniqueTrait') && set.units.some((u) => u.traits.includes(x.trait)))
      .map((x) => ({ value: x.trait, label: label('trait', x.trait) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ]);
  const unitList = $derived(pickUnits(set, costs, trait, query, (u) => label('unit', u), (x) => label('trait', x)));
  const kinds = $derived(BUILDER_KINDS.filter((k) => set.items.some((i) => i.kind === k)));
  const itemList = $derived(pickItems(set, kind, query, (i) => label('item', i)));
  const augList = $derived.by(() => {
    const w = query.toLowerCase().split(/\s+/).filter(Boolean);
    return set.augments
      .filter((a) => (!tiers.length || (a.tier != null && tiers.includes(a.tier))) && w.every((x) => label('augment', a.augment).toLowerCase().includes(x)))
      .sort((a, b) => label('augment', a.augment).localeCompare(label('augment', b.augment)));
  });
  const onBoard = $derived(new Set(board.units.map((u) => u.unit)));

  // ---- saved boards and share codes -----------------------------------------------------
  let name = $state('');
  let renaming = $state<{ id: string; name: string } | null>(null);
  let confirmDelete = $state<string | null>(null);
  let paste = $state('');

  function save(asNew: boolean) {
    if (loadedId && !asNew) {
      if (updateBoard(loadedId, { board, name: name || undefined })) toast(t('tft.bSaved'), 'good');
      else toast(t('tft.bSaveFailed'), 'error');
      return;
    }
    if (!board.units.length) return;
    const b = saveBoard(name || t('tft.bDefaultName', saved.boards.length + 1), board);
    if (!b) return toast(t('tft.bSaveFailed'), 'error');
    loadedId = b.id;
    name = '';
    toast(t('tft.bSaved'), 'good');
  }
  function rename() {
    if (!renaming) return;
    if (updateBoard(renaming.id, { name: renaming.name })) renaming = null;
    else toast(t('tft.changeFailed'), 'error');
  }
  function remove(id: string) {
    if (!deleteBoard(id)) toast(t('tft.changeFailed'), 'error');
    else if (loadedId === id) loadedId = null;
    confirmDelete = null;
  }
  function load(id: string) {
    const b = saved.boards.find((x) => x.id === id);
    if (!b) return;
    // A board saved from another set keeps only what this set has, as an imported code does.
    const r = decodeBoard(encodeBoard(b.board), known, set.set);
    if (!r.ok) return;
    board = r.board;
    sel = null;
    loadedId = id;
    report(r);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      toast(t('tft.bCopied'), 'good');
    } catch {
      toast(t('tft.bCopyFailed'), 'error');
    }
  }
  function importCode() {
    const r = decodeBoard(paste, known, set.set);
    if (!r.ok) {
      notice = { tone: 'warn', text: t(`tft.bCode.${r.error}`) };
      return;
    }
    board = r.board;
    sel = null;
    loadedId = null;
    paste = '';
    report(r);
  }
  const savedLabel = (n: number) => t('tft.bUnitsN', n);
</script>

{#snippet tile(id: string, kindName: 'unit' | 'item' | 'augment', extra: string = '')}
  <span class="tile-in" style={kindName === 'unit' ? `--c:${COST_COLOR[costOfUnit(id)] ?? 'var(--seam-strong)'}` : ''}>
    {#if kindName === 'unit'}<TftUnit {id} size={40} title="" bare />{:else}<TftIcon kind={kindName} {id} size={kindName === 'augment' ? 38 : 34} title="" />{/if}
    <span class="tn">{label(kindName, id)}</span>
    {#if extra}<span class="tx">{extra}</span>{/if}
  </span>
{/snippet}

<div class="builder">
  <section class="left">
    <div class="stats" role="group" aria-label={t('tft.bStats')}>
      <div class="lvl">
        <button class="icon-btn" aria-label={t('tft.bLevelDown')} disabled={level <= 1} onclick={() => (level -= 1)}><Icon name="minus" size={14} /></button>
        <span class="num" class:warn={over} title={t('tft.bLevelTip')}>{t('tft.bLevelCount', board.units.length, level)}</span>
        <button class="icon-btn" aria-label={t('tft.bLevelUp')} disabled={level >= 11} onclick={() => (level += 1)}><Icon name="plus" size={14} /></button>
      </div>
      <span class="num cost" title={t('tft.bGoldTip')}><i></i>{t('tft.bGold', gold)}</span>
      <span class="grow"></span>
      <button class="btn sm ghost" onclick={clearBoard} disabled={!board.units.length && !board.augments.length}><Icon name="restore" size={14} />{t('tft.bClear')}</button>
    </div>

    <div class="stage" bind:clientWidth={null, resizeStage}>
      <HexBoard
        {cells}
        w={hexWidth}
        interactive
        selected={sel}
        onpick={pickHex}
        onremove={removeHex}
        ondragunit={(h) => (drag = { kind: 'hex', ...h })}
        ondrop={dropOn}
        ondragend={dragEnded}
      />
    </div>
    <p class="hint">{t('tft.bBoardHint')}</p>

    <div class="insp" aria-live="polite">
      {#if cur}
        <div class="who">
          <TftUnit id={cur.unit} size={36} title="" bare />
          <b>{label('unit', cur.unit)}</b>
          <span class="cost-tag" style="--c:{COST_COLOR[costOfUnit(cur.unit)] ?? 'var(--seam-strong)'}"><i></i>{costOfUnit(cur.unit)}</span>
        </div>
        <Segmented label={t('tft.bStar')} value={cur.star} options={([1, 2, 3] as Star[]).map((s) => ({ value: s, label: '★'.repeat(s), hint: t('tft.bStarN', s) }))} onchange={(s) => commit(setStar(board, cur.row, cur.col, s))} />
        <div class="slots" role="group" aria-label={t('tft.bItems')}>
          {#each [0, 1, 2] as i (i)}
            {@const it = cur.items[i]}
            {#if it}
              <button class="slot full" title={t('tft.bRemoveItem', label('item', it))} aria-label={t('tft.bRemoveItem', label('item', it))} onclick={() => commit(removeItem(board, cur.row, cur.col, i))}><TftIcon kind="item" id={it} size={30} title="" /></button>
            {:else}
              <button class="slot" title={t('tft.bAddItemSlot')} aria-label={t('tft.bAddItemSlot')} onclick={() => (tab = 'items')}><Icon name="plus" size={14} /></button>
            {/if}
          {/each}
        </div>
        <button class="btn sm danger" onclick={() => removeHex(cur)}><Icon name="trash" size={14} />{t('tft.bRemoveUnit')}</button>
      {:else if sel}
        <p class="dim">{t('tft.bEmptyHex')}</p>
      {:else}
        <p class="dim">{t('tft.bNoPick')}</p>
      {/if}
    </div>

    <section class="panel">
      <h4 class="tft-h">{t('tft.bTraits')}</h4>
      {#if traits.length}
        <ul class="traits">
          {#each traits as r (r.id)}
            {@const bps = set.traits.find((x) => x.trait === r.id)?.breakpoints ?? []}
            <li class:off={!r.active}>
              {#if r.active}<TftTraitChip trait={asTrait(r)} size={18} />{:else}<span class="ghost-chip" title={label('trait', r.id)}><TftIcon kind="trait" id={r.id} size={18} title="" /><b class="num">{r.count}</b></span>{/if}
              <span class="tname">{label('trait', r.id)}</span>
              <span class="bps" aria-label={t('tft.bBreakpoints', bps.map((b) => b.count).join(' / '))}>
                {#each bps as b (b.count)}
                  <span class="bp {b.style ?? ''}" class:reached={r.count >= b.count} class:next={r.next === b.count}>{b.count}</span>
                {/each}
              </span>
              <span class="tone sr">{r.active ? t(`tft.style.${toneOf(r)}`) : ''}</span>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="dim">{t('tft.bNoTraits')}</p>
      {/if}
    </section>

    <section class="panel">
      <h4 class="tft-h">{t('tft.bAugments')}<small>{t('tft.bAugmentsN', board.augments.length, MAX_AUGMENTS)}</small></h4>
      <div class="augs">
        {#each [0, 1, 2] as i (i)}
          {@const a = board.augments[i]}
          {#if a}
            <button class="aug full" title={t('tft.bRemoveAugment', label('augment', a))} aria-label={t('tft.bRemoveAugment', label('augment', a))} onclick={() => pickAugment(a)}>
              <TftIcon kind="augment" id={a} size={30} title="" /><span>{label('augment', a)}</span><Icon name="close" size={12} />
            </button>
          {:else}
            <button class="aug" onclick={() => (tab = 'augments')}><Icon name="plus" size={14} /><span>{t('tft.bAddAugment')}</span></button>
          {/if}
        {/each}
      </div>
    </section>
  </section>

  <section class="right">
    <div class="panel pool">
      <Segmented label={t('tft.bPool')} value={tab} options={[{ value: 'units', label: t('tft.unitsShort') }, { value: 'items', label: t('tft.item') }, { value: 'augments', label: t('tft.bAugments') }]} onchange={(v) => (tab = v)} />
      <div class="filters">
        {#if tab === 'units'}
          <TftChips label={t('tft.cost')} multi options={allCosts.map((c) => ({ value: c, label: String(c), hint: t('tft.costN', c) }))} selected={costs} onchange={(v) => (costs = v)} />
          <div class="w-trait"><Select label={t('tft.bTrait')} value={trait ?? ''} options={traitOptions} onchange={(v) => (trait = v || null)} /></div>
        {:else if tab === 'items'}
          <TftChips label={t('tft.kind')} options={kinds.map((k) => ({ value: k, label: kindLabel(k) }))} selected={[kind]} onchange={(v) => (kind = v[0])} />
        {:else}
          <TftChips label={t('tft.augTier')} multi options={AUGMENT_TIERS.map((x) => ({ value: x, label: t(`tft.augTier.${x}`) }))} selected={tiers} onchange={(v) => (tiers = v)} />
        {/if}
        <label class="search">
          <Icon name="search" size={15} />
          <input class="field" bind:value={query} placeholder={t(tab === 'units' ? 'tft.searchUnits' : tab === 'items' ? 'tft.searchItems' : 'tft.searchAugments')} aria-label={t('tft.bSearch')} spellcheck="false" autocomplete="off" />
        </label>
      </div>
      <div class="grid" role="group" aria-label={t('tft.bPool')}>
        {#if tab === 'units'}
          {#each unitList as u (u.unit)}
            <button class="tile" class:used={onBoard.has(u.unit)} draggable="true" title={`${label('unit', u.unit)} (${t('tft.costN', u.cost)}) - ${u.traits.map((x) => label('trait', x)).join(', ')}`} aria-label={label('unit', u.unit)} ondragstart={(e) => dragTile(e, 'unit', u.unit)} ondragend={() => (drag = null)} onclick={() => addUnit(u.unit)}>
              {@render tile(u.unit, 'unit')}
            </button>
          {:else}<p class="dim wide">{t('tft.noMatchUnits')}</p>{/each}
        {:else if tab === 'items'}
          {#each itemList as i (i)}
            <button class="tile" draggable="true" title={label('item', i)} aria-label={label('item', i)} ondragstart={(e) => dragTile(e, 'item', i)} ondragend={() => (drag = null)} onclick={() => giveItem(i)}>
              {@render tile(i, 'item')}
            </button>
          {:else}<p class="dim wide">{t('tft.noMatchItems')}</p>{/each}
        {:else}
          {#each augList as a (a.augment)}
            <button class="tile" class:used={board.augments.includes(a.augment)} title={label('augment', a.augment)} aria-label={label('augment', a.augment)} aria-pressed={board.augments.includes(a.augment)} onclick={() => pickAugment(a.augment)}>
              {@render tile(a.augment, 'augment', a.tier ? t(`tft.augTier.${a.tier}`) : '')}
            </button>
          {:else}<p class="dim wide">{t('tft.noMatchAugments')}</p>{/each}
        {/if}
      </div>
      {#if tab === 'items' && !cur}<p class="hint">{t('tft.bItemsHint')}</p>{/if}
    </div>

    <div class="panel">
      <h4 class="tft-h">{t('tft.bShare')}</h4>
      <div class="row">
        <input class="field code" readonly value={code} aria-label={t('tft.bCodeLabel')} onfocus={(e) => e.currentTarget.select()} />
        <button class="btn sm" onclick={copy}><Icon name="duplicate" size={14} />{t('tft.bCopy')}</button>
      </div>
      <div class="row">
        <input class="field" bind:value={paste} placeholder={t('tft.bPastePlaceholder')} aria-label={t('tft.bPasteLabel')} spellcheck="false" autocomplete="off" onkeydown={(e) => e.key === 'Enter' && paste.trim() && importCode()} />
        <button class="btn sm" disabled={!paste.trim()} onclick={importCode}><Icon name="download" size={14} />{t('tft.bImport')}</button>
      </div>
      {#if notice}<p class="notice" class:warn={notice.tone === 'warn'} role="status">{notice.text}</p>{/if}
    </div>

    <div class="panel">
      <h4 class="tft-h">{t('tft.bSavedTitle')}{#if !saved.unread.boards}<small>{saved.boards.length}</small>{/if}</h4>
      <div class="row">
        <input class="field" bind:value={name} placeholder={loadedId ? (saved.boards.find((b) => b.id === loadedId)?.name ?? '') : t('tft.bNamePlaceholder')} aria-label={t('tft.bNameLabel')} maxlength="60" spellcheck="false" autocomplete="off" onkeydown={(e) => e.key === 'Enter' && save(!loadedId)} />
        {#if loadedId}<button class="btn sm primary" onclick={() => save(false)}><Icon name="disk" size={14} />{t('tft.bUpdate')}</button>{/if}
        <button class="btn sm" class:primary={!loadedId} disabled={!board.units.length} onclick={() => save(true)}><Icon name="disk" size={14} />{t('tft.bSave')}</button>
      </div>
      {#if saved.boards.length}
        <ul class="saved">
          {#each saved.boards as b (b.id)}
            <li class:on={b.id === loadedId}>
              {#if renaming?.id === b.id}
                <input class="field" bind:value={renaming.name} aria-label={t('tft.bRenameLabel')} maxlength="60" onkeydown={(e) => { if (e.key === 'Enter') rename(); else if (e.key === 'Escape') renaming = null; }} />
                <button class="icon-btn" aria-label={t('tft.bRenameSave')} onclick={rename}><Icon name="check" size={15} /></button>
              {:else}
                <button class="open" onclick={() => load(b.id)} title={t('tft.bLoad')}>
                  <b>{b.name}</b>
                  <small>{savedLabel(b.board.units.length)} · {day(b.saved)}</small>
                </button>
                <button class="icon-btn" aria-label={t('tft.bRename')} title={t('tft.bRename')} onclick={() => (renaming = { id: b.id, name: b.name })}><Icon name="edit" size={15} /></button>
                {#if confirmDelete === b.id}
                  <button class="btn sm danger solid" onclick={() => remove(b.id)}>{t('tft.bDeleteSure')}</button>
                  <button class="btn sm ghost" onclick={() => (confirmDelete = null)}>{t('tft.bCancel')}</button>
                {:else}
                  <button class="icon-btn" aria-label={t('tft.bDelete')} title={t('tft.bDelete')} onclick={() => (confirmDelete = b.id)}><Icon name="trash" size={15} /></button>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="dim">{t(saved.unread.boards ? 'tft.bReadFailed' : 'tft.bNoSaved')}</p>
      {/if}
    </div>
  </section>
</div>

<style>
  .builder {
    display: grid;
    grid-template-columns: 500px minmax(0, 1fr);
    gap: 14px;
    align-items: start;
    padding-top: 12px;
    max-width: 1200px;
  }
  @media (max-width: 980px) {
    .builder {
      grid-template-columns: minmax(0, 3fr) minmax(240px, 2fr);
    }
    .stats,
    .row {
      flex-wrap: wrap;
    }
    .row .field {
      flex-basis: 124px;
    }
  }
  @media (max-width: 760px) {
    .builder {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .left,
  .right {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    min-width: 0;
  }
  .panel {
    display: grid;
    gap: 8px;
    padding: 10px 12px 12px;
    background: var(--panel);
    border-radius: var(--r-lg);
    min-width: 0;
  }
  .panel :global(.tft-h) {
    margin: 0;
  }
  .stats {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .lvl {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .lvl .num {
    min-width: 72px;
    text-align: center;
    font-size: 14px;
  }
  .num.warn {
    color: var(--warn);
  }
  .cost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--rar-gold);
    font-size: 14px;
  }
  .cost i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--rar-gold);
  }
  .grow {
    flex: 1;
  }
  .stage {
    padding: 8px 0;
    background: var(--bg-sunk);
    border-radius: var(--r-lg);
    display: grid;
    justify-content: center;
  }
  .hint {
    color: var(--text-3);
    font-size: 12px;
    line-height: 1.4;
  }
  .dim {
    color: var(--text-3);
    font-size: 12.5px;
  }
  .insp {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    min-height: 52px;
    padding: 8px 12px;
    background: var(--panel);
    border-radius: var(--r-lg);
  }
  .who {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .who b {
    font: 600 14px var(--font-score);
  }
  .cost-tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font: 600 11px var(--font-score);
    color: var(--text-2);
  }
  .cost-tag i {
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: var(--c);
  }
  .slots {
    display: inline-flex;
    gap: 4px;
  }
  .slot {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    box-shadow: inset 0 0 0 1px var(--seam-strong);
    color: var(--text-3);
  }
  .slot:hover {
    box-shadow: inset 0 0 0 1px var(--you);
    color: var(--text);
  }
  .slot.full {
    background: var(--panel-3);
  }
  .slot.full:hover {
    box-shadow: inset 0 0 0 1px var(--death);
  }
  .traits {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 4px 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .traits li {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 26px;
  }
  .traits li.off {
    opacity: 0.55;
  }
  .ghost-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 6px 0 3px;
    border-radius: var(--r-md);
    background: var(--panel-3);
    color: var(--text-3);
    flex: none;
  }
  .ghost-chip b {
    font-size: 12px;
  }
  .tname {
    flex: 1;
    min-width: 0;
    font-size: 12.5px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .bps {
    display: inline-flex;
    gap: 3px;
    flex: none;
    font: 600 11px var(--font-score);
  }
  .bp {
    --tone: var(--text-3);
    color: var(--text-3);
    opacity: 0.7;
  }
  .bp.bronze {
    --tone: #cf8f5c;
  }
  .bp.silver {
    --tone: var(--rar-silver);
  }
  .bp.gold {
    --tone: var(--rar-gold);
  }
  .bp.prismatic {
    --tone: var(--rar-prismatic);
  }
  .bp.reached {
    color: var(--tone);
    opacity: 1;
  }
  .bp.next {
    color: var(--text);
    opacity: 1;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .augs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .aug {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 42px;
    padding: 0 8px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    box-shadow: inset 0 0 0 1px var(--seam);
    color: var(--text-3);
    font: 600 12px var(--font-ui);
    text-align: left;
  }
  .aug span {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .aug.full {
    background: var(--panel-3);
    color: var(--text);
  }
  .aug:hover {
    box-shadow: inset 0 0 0 1px var(--you);
  }
  .aug.full:hover {
    box-shadow: inset 0 0 0 1px var(--death);
  }
  /* The pool */
  .pool {
    gap: 8px;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
  }
  .w-trait {
    width: 150px;
  }
  .filters .search {
    flex: 1 1 140px;
    min-width: 120px;
    max-width: none;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(72px, 1fr));
    gap: 4px;
    max-height: 360px;
    overflow-y: auto;
    padding: 2px 4px 2px 0;
    align-content: start;
  }
  .tile {
    display: grid;
    padding: 5px 2px 4px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    color: var(--text-2);
    cursor: pointer;
    transition: background 100ms;
  }
  .tile:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .tile:active {
    cursor: grabbing;
  }
  .tile.used {
    box-shadow: inset 0 0 0 1px var(--you);
  }
  .tile-in {
    display: grid;
    justify-items: center;
    gap: 3px;
    min-width: 0;
  }
  .tn {
    max-width: 100%;
    padding: 0 2px;
    font: 500 10.5px/1.15 var(--font-ui);
    text-align: center;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
  }
  .tx {
    font: 600 9.5px var(--font-score);
    color: var(--text-3);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .wide {
    grid-column: 1 / -1;
    padding: 12px 4px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .row .field {
    flex: 1;
    min-width: 0;
  }
  .code {
    font: 500 11.5px ui-monospace, 'Cascadia Mono', Consolas, monospace;
    text-overflow: ellipsis;
  }
  .notice {
    padding: 6px 8px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--you) 12%, transparent);
    color: var(--text-2);
    font-size: 12.5px;
    line-height: 1.4;
  }
  .notice.warn {
    background: color-mix(in oklab, var(--warn) 14%, transparent);
    color: var(--warn);
  }
  .saved {
    display: grid;
    gap: 3px;
    margin: 0;
    padding: 0;
    list-style: none;
    max-height: 220px;
    overflow-y: auto;
  }
  .saved li {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 2px 4px 2px 8px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
  }
  .saved li.on {
    box-shadow: inset 0 0 0 1px var(--you);
  }
  .saved .open {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 1px;
    padding: 4px 0;
    text-align: left;
  }
  .saved .open b {
    font: 600 13px var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .saved .open small {
    color: var(--text-3);
    font-size: 11px;
  }
  .saved .open:hover b {
    color: var(--you);
  }
  .search {
    position: relative;
    display: flex;
    align-items: center;
    color: var(--text-3);
  }
  .search :global(svg) {
    position: absolute;
    left: 9px;
    pointer-events: none;
  }
  .search .field {
    width: 100%;
    padding-left: 30px;
  }
</style>
