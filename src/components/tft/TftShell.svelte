<script lang="ts" generics="D extends { fetchedAt: string }">
  /**
   * The frame of the Units, Items, Traits, Augments and Trends pages, the same as TFT Comps: title,
   * freshness line, a bar of pickers and filters, and a scrolling body that shows the state the data
   * is in (loading, offline, error, too new, missing, empty, switched off) or the page.
   */
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';
  import Select from '../Select.svelte';
  import TftFreshness from './TftFreshness.svelte';
  import { compact } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { TFT_TIERS, type TftBracket } from '../../lib/tft';
  import { entryOf, tft, type FileState } from '../../lib/tft.svelte';

  type Page = { patches: string[]; patch: string; tier: TftBracket; on: boolean; refresh: () => void };
  let {
    page,
    title,
    fs,
    bar,
    notes = [],
    notesOpen = false,
    empty = false,
    emptyTitle,
    emptyHint,
    through,
    showPatch = true,
    set,
    onpatch = () => {},
    ontier,
    children,
  }: {
    page: Page;
    title: string;
    fs: FileState<D> | undefined;
    bar?: Snippet;
    /** Lines under the freshness line (what the numbers mean). */
    notes?: string[];
    /** Show the notes at once (what the page must say plainly); else they fold under "How to read these numbers". */
    notesOpen?: boolean;
    empty?: boolean;
    emptyTitle?: string;
    emptyHint?: string;
    through?: string;
    showPatch?: boolean;
    /** The set number for the kicker. */
    set?: number;
    onpatch?: (patch: string) => void;
    ontier: (tier: TftBracket) => void;
    children: Snippet<[D]>;
  } = $props();

  const data = $derived(fs?.data);
  const bracketOptions = $derived(
    TFT_TIERS.map((b) => {
      const e = entryOf(page.patch, b);
      return { value: b, label: e ? t('tft.tierBoards', t(`tft.tier.${b}`), compact(e.boards)) : t('tft.tierNone', t(`tft.tier.${b}`)), disabled: !e };
    }),
  );
</script>

<div class="page">
  <header class="head">
    <div class="title">
      {#if page.patch && page.on}<div class="label">{t('tft.kicker', set ?? tft.index?.patches.find((p) => p.patch === page.patch)?.set ?? '', page.patch)}</div>{/if}
      <h2>{title}</h2>
      {#if data && page.on}
        <TftFreshness data={data as never} stale={Boolean(fs?.stale || tft.indexStale)} onrefresh={page.refresh} {through} />
        {#if notes.length && notesOpen}
          {#each notes as n (n)}<p class="note">{n}</p>{/each}
        {:else if notes.length}
          <details class="more"><summary>{t('tft.howToRead')}</summary>{#each notes as n (n)}<p class="note">{n}</p>{/each}</details>
        {/if}
      {/if}
    </div>
  </header>

  {#if tft.index && !tft.tooNew && page.on}
    <div class="bar">
      {#if showPatch}
        <div class="ctl w-patch"><Select label={t('tft.patch')} value={page.patch} options={page.patches.map((p) => ({ value: p, label: p === tft.index?.current ? t('tft.patchNow', p) : p }))} onchange={onpatch} /></div>
      {/if}
      <div class="ctl w-bracket"><Select label={t('tft.bracket')} value={page.tier} options={bracketOptions} onchange={ontier} /></div>
      {@render bar?.()}
    </div>
  {/if}

  <div class="scroll">
    {#if !page.on}
      <div class="empty"><Icon name="lock" size={30} /><h3>{t('tft.sectionOff')}</h3><p>{t('tft.sectionOffHint')}</p></div>
    {:else if tft.tooNew || fs?.status === 'tooNew'}
      <div class="empty"><Icon name="download" size={30} /><h3>{t('tft.tooNew')}</h3><p>{t('tft.tooNewHint')}</p></div>
    {:else if tft.indexError && !tft.index}
      <div class="empty">
        <Icon name="warn" size={30} /><h3>{t('tft.offline')}</h3><p>{t('tft.offlineHint')}</p>
        <p class="err">{tft.indexError}</p>
        <button class="btn" onclick={page.refresh}><Icon name="refresh" size={15} />{t('common.retry')}</button>
      </div>
    {:else if !tft.index || (!data && (!fs || fs.status === 'loading'))}
      <div class="wait" aria-busy="true" aria-label={t('common.loading')}>{#each Array(10) as _, i (i)}<span class="skel" style="height:52px"></span>{/each}</div>
    {:else if fs?.status === 'error' && !data}
      <div class="empty"><Icon name="warn" size={30} /><h3>{t('tft.statsError')}</h3><p class="err">{fs.error}</p><button class="btn" onclick={page.refresh}><Icon name="refresh" size={15} />{t('common.retry')}</button></div>
    {:else if fs?.status === 'missing' || !data}
      <div class="empty"><Icon name="grid" size={30} /><h3>{t('tft.statsMissing')}</h3><p>{t('tft.statsMissingHint')}</p></div>
    {:else if empty}
      <div class="empty"><Icon name="grid" size={30} /><h3>{emptyTitle ?? t('tft.statsEmpty')}</h3><p>{emptyHint ?? t('tft.statsEmptyHint')}</p></div>
    {:else}
      {@render children(data)}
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
    padding: 14px 20px 10px;
  }
  .title {
    display: grid;
    gap: 3px;
  }
  .label {
    font-family: var(--font-score);
    font-size: 11.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--you);
  }
  h2 {
    font-size: 20px;
    margin-bottom: 2px;
  }
  .note {
    max-width: 96ch;
    color: var(--text-3);
    font-size: 12.5px;
    line-height: 1.45;
  }
  .more summary {
    cursor: pointer;
    width: max-content;
    color: var(--text-3);
    font-size: 12.5px;
    font-weight: 600;
  }
  .more summary:hover {
    color: var(--text);
  }
  .more .note {
    margin-top: 4px;
  }
  .bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 10px;
    padding: 8px 20px 10px;
    border-bottom: 1px solid var(--seam);
  }
  .ctl {
    flex: none;
  }
  .w-patch {
    width: 150px;
  }
  .w-bracket {
    width: 192px;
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
