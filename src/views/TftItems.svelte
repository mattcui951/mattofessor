<script lang="ts" module>
  import type { TftItemKind } from '../lib/tft';
  import type { StatSort } from '../lib/tft-stats';

  // What the page shows, kept while the app runs.
  let sort = $state<StatSort>('place');
  let query = $state('');
  let kind = $state<TftItemKind | 'all'>('item');
  let showSmall = $state(false);
</script>

<script lang="ts">
  /**
   * TFT items: every item with its average place, top 4, top 1, play rate and change, filtered by kind
   * (completed, emblem, radiant, artifact...), the units that hold it best, and a detail with its recipe,
   * its holders and the comps that build it. Boards are estimates for Tencent's data and counts for Riot's (see the note).
   */
  import '../components/tft/tft.css';
  import Icon from '../components/Icon.svelte';
  import Select from '../components/Select.svelte';
  import Toggle from '../components/Toggle.svelte';
  import TftChips from '../components/tft/TftChips.svelte';
  import TftIcon from '../components/tft/TftIcon.svelte';
  import TftItemDetail from '../components/tft/TftItemDetail.svelte';
  import TftShell from '../components/tft/TftShell.svelte';
  import TftUnit from '../components/tft/TftUnit.svelte';
  import { compact, dec, num } from '../lib/format';
  import { t } from '../lib/i18n.svelte';
  import { ratePct, ratesAreBoards, signed, type TftBracket, type TftStats } from '../lib/tft';
  import { kindLabel, label, nameOf } from '../lib/tft.svelte';
  import { tftPage } from '../lib/tft-page.svelte';
  import { refTip, searchTextOf } from '../lib/tft-tip.svelte';
  import { focusTip } from '../lib/hover.svelte';
  import { changeDir, filterItems, kindsOf, sortStats, STAT_SORTS } from '../lib/tft-stats';
  import { tick } from 'svelte';

  let { patch: routePatch, tier: routeTier, item: openId }: { patch?: string; tier?: TftBracket; item?: string } = $props();
  const page = tftPage('tftItems', () => ({ patch: routePatch, tier: routeTier }), { stats: true, set: true, tier: true });

  const stats = $derived(page.stats);
  const data = $derived(stats?.data);
  $effect(() => {
    if (page.patch) page.sync({ name: 'tftItems', patch: page.patch, tier: page.tier, item: openId });
  });

  // A kind the bracket has no items of falls back to all of them.
  const kinds = $derived(data ? kindsOf(data.items) : []);
  const shownKind = $derived(kind === 'all' || kinds.includes(kind) ? kind : 'all');
  const rows = $derived.by(() => {
    if (!data) return [];
    const list = filterItems(data.items, shownKind, query, nameOf, searchTextOf('item')).filter((i) => showSmall || i.ranked || i.item === openId);
    return sortStats(list, sort);
  });
  const smallHidden = $derived(data && !showSmall ? filterItems(data.items, shownKind, query, nameOf, searchTextOf('item')).filter((i) => !i.ranked && i.item !== openId).length : 0);
  const kindOptions = $derived([{ value: 'all' as const, label: t('tft.kindAll') }, ...kinds.map((k) => ({ value: k as TftItemKind | 'all', label: kindLabel(k) }))]);

  async function toggle(id: string) {
    const opening = openId !== id;
    page.pick({ name: 'tftItems', patch: page.patch, tier: page.tier, item: opening ? id : undefined });
    if (opening) {
      await tick();
      document.getElementById(`tft-i-${CSS.escape(id)}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }
  const exact = $derived(ratesAreBoards(data, 'items'));
  const notes = $derived([t(exact ? 'tft.itemsNoteBoards' : 'tft.itemsNote')]);
  /** Parts the source did not answer; Riot's files never have augments, and the Augments page says so. */
  const missing = (d: TftStats) => d.missing.filter((m) => m !== 'rankings' && !(d.source === 'riot' && m === 'augments'));
  const COLS: { s: StatSort; key: string }[] = [
    { s: 'place', key: 'tft.avgPlace' },
    { s: 'top4', key: 'tft.top4' },
    { s: 'top1', key: 'tft.win' },
    { s: 'playRate', key: 'tft.playShort' },
    { s: 'change', key: 'tft.change' },
  ];
</script>

<TftShell {page} title={t('tft.itemsTitle')} fs={stats} {notes} set={data?.set} empty={!data?.items.length} emptyTitle={data?.missing.includes('rankings') ? t('tft.noRankings') : undefined} emptyHint={data?.missing.includes('rankings') ? t('tft.noRankingsHint') : undefined} onpatch={(p) => page.pick({ name: 'tftItems', patch: p, tier: page.tier })} ontier={(b) => page.pick({ name: 'tftItems', patch: page.patch, tier: b })}>
  {#snippet bar()}
    <TftChips label={t('tft.kind')} options={kindOptions} selected={[shownKind]} onchange={(v) => (kind = v[0])} />
    <div class="w-sort"><Select label={t('tft.sortBy')} value={sort} options={STAT_SORTS.map((s) => ({ value: s, label: t('tft.sortLabel', t(`tft.sort.${s}`)) }))} onchange={(s) => (sort = s)} /></div>
    <label class="search">
      <Icon name="search" size={15} />
      <input class="field" bind:value={query} placeholder={t('tft.searchItems')} aria-label={t('tft.searchItems')} spellcheck="false" autocomplete="off" />
    </label>
    <span class="tg"><Toggle label={t('tft.showSmall')} checked={showSmall} onchange={(v) => (showSmall = v)} /><span class="tgl" title={t('tft.showSmallStatTip')}>{t('tft.showSmall')}</span></span>
  {/snippet}
  {#snippet children(d)}
    {#if missing(d).length}<p class="warn-line"><Icon name="warn" size={14} />{t(d.source === 'riot' ? 'tft.partMissingRiot' : 'tft.partMissing', missing(d).join(', '))}</p>{/if}
    <div class="stbl">
      <div class="gt">
        <div class="sthead" role="row">
          <span class="h l">{t('tft.item')}</span>
          {#each COLS as c (c.s)}
            <button class="h" class:on={sort === c.s} title={c.s === 'top1' ? t('tft.winTip2') : t('tft.sortBy2', t(c.key))} onclick={() => (sort = c.s)}>{t(c.key)}</button>
          {/each}
          <span class="h l hcol">{t('tft.bestHoldersShort')}</span>
        </div>
        {#each rows as it (it.item)}
          {@const dir = changeDir(it.change)}
          {@const n = it.boards == null ? '' : num(it.boards)}
          <div class="sitem" id={`tft-i-${it.item}`}>
            <button class="srow" class:open={openId === it.item} class:small={!it.ranked} aria-expanded={openId === it.item} aria-label={label('item', it.item)} use:focusTip={() => refTip('item', it.item)} onclick={() => toggle(it.item)}>
              <span class="who">
                <TftIcon kind="item" id={it.item} size={32} title="" />
                <span class="nm">
                  <b>{label('item', it.item)}</b>
                  <small>{kindLabel(it.kind)}</small>
                  {#if !it.ranked}<span class="small-tag" title={t('tft.smallStatTip', n || '?', num(d.floors.build))}>{t('tft.small')}{it.boards != null ? ` · n ${compact(it.boards)}` : ''}</span>{/if}
                </span>
              </span>
              <span class="num-c place" title={t('tft.placeTipStat', dec(it.avgPlace, 2), n || '?')}><b>{dec(it.avgPlace, 2)}</b></span>
              <span class="num-c" title={t('tft.top4Tip', ratePct(it.top4), n || '?')}><b>{ratePct(it.top4)}%</b></span>
              <span class="num-c" title={t('tft.winTip', ratePct(it.top1), n || '?')}><b>{ratePct(it.top1)}%</b></span>
              <span class="num-c" title={t(exact ? 'tft.playTipItemBoards' : 'tft.playTipUnit', ratePct(it.playRate), n || '?')}><b>{ratePct(it.playRate)}%</b>{#if it.boards != null}<small>{exact ? '' : '~'}{compact(it.boards)}</small>{/if}</span>
              <span class="num-c chg {dir}" title={dir === 'none' ? t('tft.changeNone') : t('tft.changeTip')}>
                <b>{dir === 'better' ? '▲' : dir === 'worse' ? '▼' : ''} {it.change == null ? '-' : signed(it.change)}</b>
              </span>
              <span class="mid hcol">
                {#each (it.topHolders.length ? it.topHolders : it.holders.map((h) => h.unit)).slice(0, 3) as u (u)}<TftUnit id={u} size={26} title="" bare />{/each}
              </span>
            </button>
            {#if openId === it.item}<TftItemDetail item={it} patch={page.patch} tier={page.tier} {exact} />{/if}
          </div>
        {:else}
          <div class="empty sempty"><h3>{t('tft.noMatchItems')}</h3><p>{t('tft.noMatchHint')}</p></div>
        {/each}
        {#if smallHidden > 0}<p class="sfoot">{t('tft.smallHiddenStat', smallHidden, num(d.floors.build))}</p>{/if}
      </div>
    </div>
  {/snippet}
</TftShell>

<style>
  .gt {
    --cols: minmax(190px, 1.3fr) 76px 56px 52px 62px 72px minmax(100px, 0.7fr);
    display: grid;
    gap: 3px;
  }
  .hcol {
    gap: 6px;
    padding-left: 12px;
  }
  .tg {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .tgl {
    font-size: 12.5px;
    color: var(--text-2);
    font-weight: 600;
    white-space: nowrap;
  }
  .warn-line {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 0 0;
    color: var(--warn);
    font-size: 12.5px;
  }
  @container (max-width: 760px) {
    .gt {
      --cols: minmax(150px, 1.2fr) 74px 54px 50px 60px 68px;
    }
    .hcol {
      display: none;
    }
  }
</style>
