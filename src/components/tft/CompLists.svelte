<script lang="ts">
  /**
   * The player's own comp tier lists, kept in this app (`tft-lists-v1`, no sign-in). Comps of the
   * current patch go into tiers by drag or by picking a comp and then a tier; tiers can be renamed,
   * comps reordered and given a note. A list leaves as a share code or as a PNG.
   */
  import Icon from '../Icon.svelte';
  import Select from '../Select.svelte';
  import TftUnit from './TftUnit.svelte';
  import { t } from '../../lib/i18n.svelte';
  import { app, go, toast } from '../../lib/state.svelte';
  import { compName, type TftBracket, type TftComp } from '../../lib/tft';
  import { iconOf, label, nameOf } from '../../lib/tft.svelte';
  import { renderListPng, tierColor } from '../../lib/tft-list-image';
  import { decodeList, encodeList, moveComp, newList, parseCompId, type CompList } from '../../lib/tft-tools';
  import { deleteList, putList, saved } from '../../lib/tft-tools.svelte';
  import { searchComps } from '../../lib/tft';

  let { comps, patch, tier, pickId }: { comps: TftComp[]; patch: string; tier: TftBracket; pickId?: string } = $props();

  // svelte-ignore state_referenced_locally
  let currentId = $state<string | null>(pickId && saved.lists.some((l) => l.id === pickId) ? pickId : (saved.lists[0]?.id ?? null));
  const list = $derived(saved.lists.find((l) => l.id === currentId) ?? null);
  $effect(() => {
    if (currentId && !list) currentId = saved.lists[0]?.id ?? null;
  });
  $effect(() => {
    try {
      if (app.route.name === 'tftLists') history.replaceState(null, '', currentId ? `#/tft/lists/${encodeURIComponent(currentId)}` : '#/tft/lists');
    } catch {
      /* no address to keep */
    }
  });

  const byId = $derived(new Map(comps.map((c) => [c.id, c])));
  /** A comp's name: from the patch's data in the UI language, else read from its id. */
  function nameFor(id: string): string {
    const c = byId.get(id);
    if (c) return compName(c, nameOf);
    const p = parseCompId(id);
    const carry = label('unit', p.carry);
    return p.trait ? `${label('trait', p.trait)} ${carry}` : carry;
  }
  const carryOf = (id: string) => byId.get(id)?.carry ?? parseCompId(id).carry;

  /** Passes on whether a change was stored, and says so when it was not. */
  function kept(ok: boolean) {
    if (!ok) toast(t('tft.changeFailed'), 'error');
    return ok;
  }
  const edit = (next: CompList) => kept(putList(next));

  // ---- lists -----------------------------------------------------------------------
  let naming = $state<string | null>(null);
  let confirmDelete = $state(false);
  function selectList(id: string | null) {
    currentId = id;
    if (app.route.name === 'tftLists') app.route.list = id ?? undefined;
    naming = null;
    confirmDelete = false;
    picked = null;
  }
  function create() {
    const l = newList(t('tft.lDefaultName', saved.lists.length + 1));
    if (!edit(l)) return;
    selectList(l.id);
    naming = l.name;
  }
  function rename() {
    if (list && edit({ ...list, name: naming?.trim() || list.name })) naming = null;
  }
  function removeList() {
    if (!list) return;
    if (!kept(deleteList(list.id))) return;
    selectList(saved.lists[0]?.id ?? null);
  }

  // ---- comps -----------------------------------------------------------------------
  let query = $state('');
  const placed = $derived(new Set(list?.tiers.flatMap((x) => x.comps) ?? []));
  const pool = $derived(
    searchComps(
      comps.filter((c) => c.ranked && !placed.has(c.id)),
      query,
      nameOf,
    ).sort((a, b) => a.avgPlace - b.avgPlace),
  );
  let picked = $state<string | null>(null);
  const pickedTier = $derived(list?.tiers.find((x) => x.comps.includes(picked ?? '')));
  function place(id: string, tierId: string | null, index = Infinity) {
    if (!list) return;
    edit(moveComp(list, id, tierId, index));
  }
  function shift(by: -1 | 1) {
    if (!list || !picked || !pickedTier) return;
    const i = pickedTier.comps.indexOf(picked);
    place(picked, pickedTier.id, i + by);
  }
  function setNote(id: string, text: string) {
    if (!list) return;
    const notes = { ...list.notes };
    if (text.trim()) notes[id] = text.slice(0, 280);
    else delete notes[id];
    edit({ ...list, notes, updated: Date.now() });
  }
  function renameTier(id: string, name: string) {
    if (!list) return;
    edit({ ...list, tiers: list.tiers.map((x) => (x.id === id ? { ...x, name: name.slice(0, 24) } : x)), updated: Date.now() });
  }
  function openComp(id: string) {
    go({ name: 'tftComps', patch, tier, comp: id });
  }

  // ---- drag ------------------------------------------------------------------------
  let drag = $state<string | null>(null);
  let overTier = $state<string | null>(null);
  function dropIn(tierId: string, index = Infinity) {
    const id = drag;
    drag = null;
    overTier = null;
    if (id) place(id, tierId, index);
  }

  // ---- share and image ---------------------------------------------------------------
  let paste = $state('');
  let notice = $state<{ warn: boolean; text: string } | null>(null);
  async function copyCode() {
    if (!list) return;
    try {
      await navigator.clipboard.writeText(encodeList(list));
      toast(t('tft.bCopied'), 'good');
    } catch {
      toast(t('tft.bCopyFailed'), 'error');
    }
  }
  function importCode() {
    const r = decodeList(paste);
    if (!r.ok) {
      notice = { warn: true, text: t(`tft.lCode.${r.error}`) };
      return;
    }
    notice = null;
    if (!edit(r.list)) return;
    selectList(r.list.id);
    paste = '';
    const n = r.list.tiers.reduce((s, x) => s + x.comps.length, 0);
    notice = { warn: false, text: t('tft.lImported', r.list.name, n) };
  }
  let busy = $state(false);
  async function image(): Promise<Blob | null> {
    if (!list) return null;
    busy = true;
    try {
      return await renderListPng(list, (id) => ({ id, name: nameFor(id), icon: iconOf('unit', carryOf(id)) }), t('tft.lImageSub', patch));
    } catch {
      toast(t('tft.lImageFailed'), 'error');
      return null;
    } finally {
      busy = false;
    }
  }
  async function savePng() {
    const b = await image();
    if (!b || !list) return;
    const url = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${list.name.replace(/[^\p{L}\p{N}_-]+/gu, '-') || 'tft-list'}.png`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(t('tft.lImageSaved'), 'good');
  }
  async function copyPng() {
    const b = await image();
    if (!b) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
      toast(t('tft.lImageCopied'), 'good');
    } catch {
      toast(t('tft.bCopyFailed'), 'error');
    }
  }
</script>

{#snippet chip(id: string, from: string | null)}
  {@const c = byId.get(id)}
  <button
    class="chip"
    class:sel={picked === id}
    class:gone={!c}
    draggable="true"
    aria-pressed={picked === id}
    title={c ? nameFor(id) : t('tft.lGone', nameFor(id))}
    ondragstart={(e) => {
      drag = id;
      e.dataTransfer?.setData('text/plain', id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    }}
    ondragend={() => {
      drag = null;
      overTier = null;
    }}
    ondragover={(e) => from && e.preventDefault()}
    ondrop={(e) => {
      if (!from || !list) return;
      e.preventDefault();
      e.stopPropagation();
      const idx = list.tiers.find((x) => x.id === from)?.comps.indexOf(id) ?? Infinity;
      dropIn(from, idx);
    }}
    onclick={() => (picked = picked === id ? null : id)}
  >
    <TftUnit id={carryOf(id)} size={40} title="" bare />
    <span class="cn">{nameFor(id)}</span>
    {#if list?.notes[id]}<span class="note-dot" title={list.notes[id]} aria-label={t('tft.lHasNote')}><Icon name="edit" size={10} /></span>{/if}
  </button>
{/snippet}

<div class="lists">
  <div class="toolbar">
    {#if saved.lists.length}
      <div class="w-list"><Select label={t('tft.lPick')} value={currentId ?? ''} options={saved.lists.map((l) => ({ value: l.id, label: l.name }))} onchange={selectList} /></div>
    {/if}
    <button class="btn sm primary" onclick={create}><Icon name="plus" size={14} />{t('tft.lNew')}</button>
    {#if list}
      <button class="btn sm" onclick={() => (naming = list.name)}><Icon name="edit" size={14} />{t('tft.bRename')}</button>
      {#if confirmDelete}
        <button class="btn sm danger solid" onclick={removeList}>{t('tft.lDeleteSure')}</button>
        <button class="btn sm ghost" onclick={() => (confirmDelete = false)}>{t('tft.bCancel')}</button>
      {:else}
        <button class="btn sm danger" onclick={() => (confirmDelete = true)}><Icon name="trash" size={14} />{t('tft.bDelete')}</button>
      {/if}
      <span class="grow"></span>
      <button class="btn sm" onclick={copyCode}><Icon name="duplicate" size={14} />{t('tft.bCopy')}</button>
      <button class="btn sm" disabled={busy} onclick={savePng}><Icon name="image" size={14} />{t('tft.lSavePng')}</button>
      <button class="btn sm" disabled={busy} onclick={copyPng}><Icon name="camera" size={14} />{t('tft.lCopyPng')}</button>
    {/if}
  </div>
  {#if naming != null && list}
    <div class="namer">
      <input class="field" bind:value={naming} maxlength="60" aria-label={t('tft.lNameLabel')} onkeydown={(e) => { if (e.key === 'Enter') rename(); else if (e.key === 'Escape') naming = null; }} />
      <button class="btn sm primary" onclick={rename}>{t('tft.bRenameSave')}</button>
      <button class="btn sm ghost" onclick={() => (naming = null)}>{t('tft.bCancel')}</button>
    </div>
  {/if}
  <div class="import">
    <input class="field" bind:value={paste} placeholder={t('tft.lPastePlaceholder')} aria-label={t('tft.lPasteLabel')} spellcheck="false" autocomplete="off" onkeydown={(e) => e.key === 'Enter' && paste.trim() && importCode()} />
    <button class="btn sm" disabled={!paste.trim()} onclick={importCode}><Icon name="download" size={14} />{t('tft.bImport')}</button>
    {#if notice}<span class="notice" class:warn={notice.warn} role="status">{notice.text}</span>{/if}
  </div>

  {#if !list}
    <div class="empty"><Icon name="rows" size={30} /><h3>{t(saved.unread.lists ? 'tft.lReadFailed' : 'tft.lNone')}</h3><p>{t('tft.lNoneHint')}</p><button class="btn primary" onclick={create}><Icon name="plus" size={15} />{t('tft.lNew')}</button></div>
  {:else}
    <div class="editor">
      <div class="tiers">
        {#each list.tiers as tr, ti (tr.id)}
          <div class="tier" class:over={overTier === tr.id} style="--tc:{tierColor(ti)}" role="group" aria-label={tr.name} ondragover={(e) => { if (drag) { e.preventDefault(); overTier = tr.id; } }} ondragleave={() => (overTier = null)} ondrop={(e) => { e.preventDefault(); dropIn(tr.id); }}>
            <input class="tname" value={tr.name} maxlength="24" aria-label={t('tft.lTierName', ti + 1)} onchange={(e) => renameTier(tr.id, e.currentTarget.value)} />
            <div class="items">
              {#each tr.comps as id (id)}{@render chip(id, tr.id)}{/each}
              {#if !tr.comps.length}<span class="drop-hint">{t('tft.lDropHint')}</span>{/if}
            </div>
          </div>
        {/each}
      </div>

      <aside class="side">
        {#if picked}
          <div class="detail" aria-live="polite">
            <div class="dh">
              <TftUnit id={carryOf(picked)} size={36} title="" bare />
              <b>{nameFor(picked)}</b>
              <button class="icon-btn" aria-label={t('tft.lDeselect')} onclick={() => (picked = null)}><Icon name="close" size={14} /></button>
            </div>
            <div class="mv" role="group" aria-label={t('tft.lMoveTo')}>
              {#each list.tiers as tr, ti (tr.id)}
                <button class="tbtn" class:on={pickedTier?.id === tr.id} style="--tc:{tierColor(ti)}" aria-pressed={pickedTier?.id === tr.id} onclick={() => place(picked!, tr.id)}>{tr.name || ti + 1}</button>
              {/each}
            </div>
            {#if pickedTier}
              <div class="row">
                <button class="btn sm" disabled={pickedTier.comps.indexOf(picked) === 0} onclick={() => shift(-1)}><Icon name="chevron-left" size={14} />{t('tft.lEarlier')}</button>
                <button class="btn sm" disabled={pickedTier.comps.indexOf(picked) === pickedTier.comps.length - 1} onclick={() => shift(1)}>{t('tft.lLater')}<Icon name="chevron-right" size={14} /></button>
                <button class="btn sm ghost" onclick={() => { place(picked!, null); picked = null; }}><Icon name="close" size={14} />{t('tft.lTakeOut')}</button>
              </div>
              <label class="nl">
                <span>{t('tft.lNote')}</span>
                <textarea class="field" rows="3" maxlength="280" value={list.notes[picked] ?? ''} placeholder={t('tft.lNotePlaceholder')} onchange={(e) => setNote(picked!, e.currentTarget.value)}></textarea>
              </label>
            {/if}
            {#if byId.has(picked)}<button class="btn sm ghost" onclick={() => openComp(picked!)}><Icon name="open" size={14} />{t('tft.lOpenComp')}</button>{/if}
          </div>
        {:else}
          <p class="hint">{t('tft.lHint')}</p>
        {/if}

        <div class="poolbox">
          <h4 class="tft-h">{t('tft.lPool')}<small>{pool.length}</small></h4>
          <label class="search">
            <Icon name="search" size={15} />
            <input class="field" bind:value={query} placeholder={t('tft.search')} aria-label={t('tft.search')} spellcheck="false" autocomplete="off" />
          </label>
          <div class="pool" ondragover={(e) => { if (drag && placed.has(drag)) e.preventDefault(); }} ondrop={(e) => { e.preventDefault(); if (drag) place(drag, null); drag = null; }} role="group" aria-label={t('tft.lPool')}>
            {#each pool as c (c.id)}{@render chip(c.id, null)}{:else}<p class="dim">{t('tft.noMatch')}</p>{/each}
          </div>
        </div>
      </aside>
    </div>
  {/if}
</div>

<style>
  .lists {
    display: grid;
    gap: 8px;
    padding-top: 10px;
    max-width: 1280px;
  }
  .toolbar,
  .import,
  .namer {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 8px;
  }
  .grow {
    flex: 1;
  }
  .w-list {
    width: 200px;
  }
  .import .field {
    flex: 0 1 340px;
    min-width: 160px;
  }
  .namer .field {
    flex: 0 1 280px;
  }
  .notice {
    font-size: 12.5px;
    color: var(--text-2);
  }
  .notice.warn {
    color: var(--warn);
  }
  .editor {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: 14px;
    align-items: start;
  }
  .tiers {
    display: grid;
    gap: 4px;
  }
  .tier {
    display: grid;
    grid-template-columns: 74px minmax(0, 1fr);
    min-height: 66px;
    background: var(--panel);
    border-radius: var(--r-lg);
    overflow: hidden;
    transition: box-shadow 100ms;
  }
  .tier.over {
    box-shadow: inset 0 0 0 2px var(--win);
  }
  .tname {
    width: 100%;
    min-width: 0;
    text-align: center;
    background: var(--tc);
    color: #0b0d10;
    font: 700 22px var(--font-score);
    padding: 0 4px;
    border-radius: 0;
  }
  .tname:focus-visible {
    outline: 2px solid var(--text);
    outline-offset: -3px;
  }
  .items {
    display: flex;
    flex-wrap: wrap;
    align-content: flex-start;
    gap: 4px;
    padding: 6px;
    min-width: 0;
  }
  .drop-hint {
    align-self: center;
    padding-left: 6px;
    color: var(--text-3);
    font-size: 12px;
  }
  .chip {
    position: relative;
    display: grid;
    justify-items: center;
    gap: 2px;
    width: 84px;
    padding: 4px 2px 3px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    color: var(--text-2);
    cursor: grab;
    transition: background 100ms;
  }
  .chip:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .chip.sel {
    box-shadow: inset 0 0 0 2px var(--you);
    color: var(--text);
  }
  .chip.gone {
    opacity: 0.6;
  }
  .cn {
    max-width: 100%;
    font: 500 10.5px/1.15 var(--font-ui);
    text-align: center;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
  }
  .note-dot {
    position: absolute;
    top: 2px;
    right: 2px;
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--objective);
    color: #0b0d10;
  }
  .side {
    display: grid;
    gap: 10px;
    min-width: 0;
    position: sticky;
    top: 0;
  }
  .hint {
    color: var(--text-3);
    font-size: 12.5px;
    line-height: 1.45;
  }
  .detail,
  .poolbox {
    display: grid;
    gap: 8px;
    padding: 10px 12px;
    background: var(--panel);
    border-radius: var(--r-lg);
  }
  .poolbox :global(.tft-h) {
    margin: 0;
  }
  .dh {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .dh b {
    flex: 1;
    min-width: 0;
    font: 600 13.5px var(--font-score);
  }
  .mv {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .tbtn {
    min-width: 34px;
    height: 30px;
    padding: 0 8px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    box-shadow: inset 0 0 0 1px var(--seam-strong);
    color: var(--text);
    font: 700 14px var(--font-score);
  }
  .tbtn:hover {
    background: var(--panel-3);
  }
  .tbtn.on {
    background: var(--tc);
    color: #0b0d10;
    box-shadow: none;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .nl {
    display: grid;
    gap: 4px;
    font-size: 12px;
    color: var(--text-3);
    font-weight: 600;
  }
  .nl textarea {
    resize: vertical;
    font-weight: 400;
    min-height: 56px;
  }
  .pool {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    max-height: 340px;
    overflow-y: auto;
    padding-right: 2px;
  }
  .dim {
    color: var(--text-3);
    font-size: 12.5px;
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
  @media (max-width: 1100px) {
    .editor {
      grid-template-columns: minmax(0, 1fr) 260px;
    }
  }
</style>
