<script lang="ts">
  /**
   * The frame of the TFT tools (Team Builder, Comp Lists, Tables, Recipes): kicker, title, an optional
   * patch picker and bar, and a scrolling body that shows the state the data is in (switched off, app too
   * old, offline, loading, error, missing) or the page. Their own data (boards, lists) is local, so only
   * the set data or the comps they read can be missing.
   */
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';
  import Select from '../Select.svelte';
  import { t } from '../../lib/i18n.svelte';
  import { tft } from '../../lib/tft.svelte';

  type Page = { patches: string[]; patch: string; on: boolean; refresh: () => void };
  let {
    page,
    title,
    bundled,
    status = 'ok',
    error,
    pickPatch,
    note,
    bar,
    children,
  }: {
    page: Page;
    title: string;
    bundled?: { set: number; patch: string };
    /** The state of the data the page reads (set file, comps). */
    status?: 'loading' | 'ok' | 'error' | 'missing' | 'tooNew';
    error?: string;
    /** Shows the patch picker when given. */
    pickPatch?: (patch: string) => void;
    note?: string;
    bar?: Snippet;
    children: Snippet;
  } = $props();
  const set = $derived(bundled?.set ?? tft.index?.patches.find((p) => p.patch === page.patch)?.set);
  const patch = $derived(bundled?.patch ?? page.patch);
</script>

<div class="page">
  <header class="head">
    <h2 class="tft-heading">{title} {#if patch && page.on}<small>{t('tft.kicker', set ?? '', patch)}</small>{/if}</h2>
    {#if note && page.on}<p class="note">{note}</p>{/if}
  </header>

  {#if tft.index && !tft.tooNew && page.on && (pickPatch || bar)}
    <div class="bar">
      {#if pickPatch}
        <div class="w-patch"><Select label={t('tft.patch')} value={page.patch} options={page.patches.map((p) => ({ value: p, label: p === tft.index?.current ? t('tft.patchNow', p) : p }))} onchange={pickPatch} /></div>
      {/if}
      {@render bar?.()}
    </div>
  {/if}

  <div class="scroll">
    {#if !page.on}
      <div class="empty"><Icon name="lock" size={30} /><h3>{t('tft.sectionOff')}</h3><p>{t('tft.sectionOffHint')}</p></div>
    {:else if tft.tooNew || status === 'tooNew'}
      <div class="empty"><Icon name="download" size={30} /><h3>{t('tft.tooNew')}</h3><p>{t('tft.tooNewHint')}</p></div>
    {:else if bundled}
      <p class="note" role="status">{t('tft.staleSaved')} <button class="btn sm" onclick={page.refresh}><Icon name="refresh" size={14} />{t('common.retry')}</button></p>
      {@render children()}
    {:else if tft.indexError && !tft.index}
      <div class="empty">
        <Icon name="warn" size={30} /><h3>{t('tft.offline')}</h3><p>{t('tft.offlineHint')}</p>
        <p class="err">{tft.indexError}</p>
        <button class="btn" onclick={page.refresh}><Icon name="refresh" size={15} />{t('common.retry')}</button>
      </div>
    {:else if !tft.index || status === 'loading'}
      <div class="wait" aria-busy="true" aria-label={t('common.loading')}>{#each Array(6) as _, i (i)}<span class="skel" style="height:52px"></span>{/each}</div>
    {:else if status === 'error'}
      <div class="empty"><Icon name="warn" size={30} /><h3>{t('tft.statsError')}</h3><p class="err">{error}</p><button class="btn" onclick={page.refresh}><Icon name="refresh" size={15} />{t('common.retry')}</button></div>
    {:else if status === 'missing'}
      <div class="empty"><Icon name="grid" size={30} /><h3>{t('tft.toolMissing')}</h3><p>{t('tft.toolMissingHint')}</p></div>
    {:else}
      {@render children()}
    {/if}
  </div>
</div>

<style>
  .page {
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .head {
    display: grid;
    gap: 3px;
    padding: 14px 20px 10px;
  }
  .note {
    max-width: 96ch;
    color: var(--text-3);
    font-size: 12.5px;
    line-height: 1.45;
  }
  .bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 10px;
    padding: 8px 20px 10px;
    border-bottom: 1px solid var(--seam);
  }
  .w-patch {
    width: 150px;
    flex: none;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 14px 24px 20px;
  }
  .wait {
    display: grid;
    gap: 6px;
    padding-top: 12px;
  }
  .empty .err {
    max-width: 70ch;
    font-size: 12px;
    word-break: break-word;
  }
</style>
