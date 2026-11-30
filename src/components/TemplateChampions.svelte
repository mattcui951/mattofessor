<script lang="ts">
  /**
   * Chooses the champions that use a build template (admin): the ones ticked get a set following
   * it, the ones unticked lose theirs. Classes and a search (any language, pinyin) narrow the
   * grid; "tick all" acts on what is shown.
   */
  import { untrack } from 'svelte';
  import Icon from './Icon.svelte';
  import Img from './Img.svelte';
  import { champIcon, dd } from '../lib/dd.svelte';
  import { champIndex, loadChampSearch } from '../lib/champFind.svelte';
  import { searchChamps } from '../lib/champSearch';
  import { content, editContent } from '../lib/content.svelte';
  import { i18n, t } from '../lib/i18n.svelte';
  import { locale } from '../lib/locales';
  import { errorText, toast } from '../lib/state.svelte';
  import { linkedChampions } from '../lib/templates';
  import type { BuildTemplate, ChampClass } from '../lib/types';

  let { template, onclose }: { template: BuildTemplate; onclose: (added: number[], removed: number[]) => void } = $props();

  const CLASSES: ChampClass[] = ['Fighter', 'Mage', 'Assassin', 'Marksman', 'Tank', 'Support'];
  // Who used it when the dialog opened.
  const before = untrack(() => new Set(linkedChampions(content.data, template.id)));
  let chosen = $state(new Set(before));
  let cls = $state<'all' | ChampClass>('all');
  let query = $state('');
  let busy = $state(false);

  loadChampSearch();
  const index = $derived(champIndex());
  const shown = $derived.by(() => {
    const all = Object.entries(dd.data?.champions ?? {})
      .map(([id, c]) => ({ id: Number(id), ...c }))
      .sort((a, b) => a.name.localeCompare(b.name, locale(i18n.lang).tag));
    const inClass = cls === 'all' ? all : all.filter((c) => c.tags.includes(cls));
    if (!query.trim()) return inClass;
    const rank = new Map(searchChamps(index, query, Infinity).map((h, i) => [h.id, i]));
    return inClass.filter((c) => rank.has(c.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  });
  const added = $derived([...chosen].filter((id) => !before.has(id)));
  const removed = $derived([...before].filter((id) => !chosen.has(id)));

  function toggle(id: number) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    chosen = next;
  }
  function all(on: boolean) {
    const next = new Set(chosen);
    for (const c of shown) on ? next.add(c.id) : next.delete(c.id);
    chosen = next;
  }

  async function apply() {
    busy = true;
    try {
      await editContent({ kind: 'linkTemplate', id: template.id, champions: [...chosen] });
      toast(t('mayhem.tplApplied', template.title, chosen.size), 'good');
      onclose(added, removed);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !busy && onclose([], [])} />

<div class="scrim" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && !busy && onclose([], [])}>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="tpl-champs-title">
    <header>
      <h3 id="tpl-champs-title">{t('mayhem.tplChampsTitle', template.title)}</h3>
      <button class="icon-btn sm" aria-label={t('common.close')} title={t('common.close')} disabled={busy} onclick={() => onclose([], [])}><Icon name="close" size={14} /></button>
    </header>
    <p class="dim hint">{t('mayhem.tplChampsHint')}</p>
    <div class="tools">
      <div class="classes" role="tablist" aria-label={t('meta.class')}>
        {#each ['all', ...CLASSES] as const as c (c)}
          <button role="tab" aria-selected={cls === c} class:on={cls === c} onclick={() => (cls = c)}>
            {c === 'all' ? t('meta.allClasses') : t(`class.${c}`)}
          </button>
        {/each}
      </div>
      <div class="search">
        <Icon name="search" size={14} />
        <input class="field" bind:value={query} placeholder={t('builds.search')} spellcheck="false" autocomplete="off" />
      </div>
      <button class="btn sm ghost" onclick={() => all(true)}>{t('mayhem.tplTickShown')}</button>
      <button class="btn sm ghost" onclick={() => all(false)}>{t('mayhem.tplUntickShown')}</button>
    </div>
    <div class="grid">
      {#each shown as c (c.id)}
        {@const on = chosen.has(c.id)}
        <button class="c" class:on class:new={on && !before.has(c.id)} class:gone={!on && before.has(c.id)} aria-pressed={on} title={c.name} onclick={() => toggle(c.id)}>
          <span class="pic"><Img src={champIcon(c.id)} size={40} alt={c.name} />{#if on}<span class="tick">✓</span>{/if}</span>
          <span class="nm">{c.name}</span>
        </button>
      {:else}
        <p class="dim empty">{t('search.noMatch')}</p>
      {/each}
    </div>
    <footer>
      <span class="sum">
        {t('mayhem.tplUsedBy', chosen.size)}
        {#if added.length}<b class="plus">+{added.length}</b>{/if}
        {#if removed.length}<b class="minus">−{removed.length}</b>{/if}
      </span>
      {#if removed.length}<span class="warn">{t('mayhem.tplRemoveWarn', removed.length)}</span>{/if}
      <span class="grow"></span>
      <button class="btn sm ghost" disabled={busy} onclick={() => onclose([], [])}>{t('mayhem.cancel')}</button>
      <button class="btn sm primary" disabled={busy || (!added.length && !removed.length)} onclick={apply}>{t('mayhem.tplApply')}</button>
    </footer>
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 200;
    display: grid;
    place-items: center;
    padding: 24px;
    background: rgb(0 0 0 / 0.5);
    animation: fade 140ms var(--ease-out);
  }
  .dialog {
    width: min(860px, 100%);
    max-height: min(720px, 100%);
    display: grid;
    grid-template-rows: auto auto auto 1fr auto;
    gap: 10px;
    padding: 16px 18px;
    background: var(--panel);
    border: 1px solid var(--seam-strong);
    border-radius: var(--r-lg);
    box-shadow: var(--shadow-pop);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h3 {
    margin: 0;
    font-size: 15px;
  }
  .hint {
    margin: 0;
    font-size: 12.5px;
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .classes {
    display: flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
  }
  .classes button {
    padding: 4px 10px;
    border-radius: var(--r-sm);
    font-size: 12.5px;
    color: var(--text-2);
  }
  .classes button:hover {
    color: var(--text);
  }
  .classes button.on {
    color: var(--you);
    background: var(--panel-3);
  }
  .search {
    flex: 1;
    min-width: 160px;
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--text-3);
  }
  .search .field {
    flex: 1;
    height: 28px;
    font-size: 12.5px;
  }
  .grid {
    min-height: 0;
    overflow-y: auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(70px, 1fr));
    gap: 4px;
    align-content: start;
    padding: 2px;
  }
  .c {
    display: grid;
    justify-items: center;
    gap: 3px;
    padding: 5px 2px;
    border-radius: var(--r-md);
    color: var(--text-3);
    font-size: 11px;
    min-width: 0;
  }
  .c:hover {
    background: var(--panel-2);
    color: var(--text);
  }
  .pic {
    position: relative;
    display: block;
    border-radius: var(--r-md);
    opacity: 0.55;
    filter: saturate(0.4);
    transition: opacity 120ms, filter 120ms;
  }
  .c:hover .pic {
    opacity: 0.85;
  }
  .c.on {
    color: var(--text);
  }
  .c.on .pic {
    opacity: 1;
    filter: none;
    box-shadow: 0 0 0 2px var(--you);
  }
  .c.new .pic {
    box-shadow: 0 0 0 2px var(--win);
  }
  .c.gone .pic {
    box-shadow: 0 0 0 2px var(--death);
  }
  .tick {
    position: absolute;
    right: -4px;
    bottom: -4px;
    width: 16px;
    height: 16px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    font-size: 10px;
    font-weight: 700;
    color: var(--bg-sunk);
    background: var(--you);
  }
  .c.new .tick {
    background: var(--win);
  }
  .nm {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .empty {
    grid-column: 1 / -1;
  }
  footer {
    display: flex;
    align-items: center;
    gap: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--seam);
    font-size: 12.5px;
  }
  .plus {
    margin-left: 6px;
    color: var(--win);
  }
  .minus {
    margin-left: 6px;
    color: var(--death);
  }
  .warn {
    color: var(--warn);
  }
  .grow {
    flex: 1;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
