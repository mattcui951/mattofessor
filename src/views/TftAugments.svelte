<script lang="ts" module>
  import type { AugmentSort, AugmentTier } from '../lib/tft-stats';

  let sort = $state<AugmentSort>('place');
  let query = $state('');
  let tiers = $state<AugmentTier[]>([]);
  let showSmall = $state(false);
</script>

<script lang="ts">
  /**
   * TFT augments: average place overall and by pick slot (2-1, 3-2, 4-2) and the share of boards that
   * took it. Average place and share only: no win rate, top 1 or top 4 for augments, ever (Riot's TFT
   * policy), which the page says.
   */
  import '../components/tft/tft.css';
  import Icon from '../components/Icon.svelte';
  import Select from '../components/Select.svelte';
  import Toggle from '../components/Toggle.svelte';
  import TftChips from '../components/tft/TftChips.svelte';
  import TftIcon from '../components/tft/TftIcon.svelte';
  import TftShell from '../components/tft/TftShell.svelte';
  import { compact, dec, num } from '../lib/format';
  import { t } from '../lib/i18n.svelte';
  import { isRiotRegion, type TftBracket } from '../lib/tft';
  import RefNote from '../components/tft/ref/RefNote.svelte';
  import { label, nameOf, refData } from '../lib/tft.svelte';
  import { refAugment } from '../lib/tft-ref';
  import { plainRich } from '../lib/richtext';
  import { tftPage } from '../lib/tft-page.svelte';
  import { searchTextOf } from '../lib/tft-tip.svelte';
  import { AUGMENT_TIERS, filterAugments, pickPlace, sortAugments } from '../lib/tft-stats';

  let { patch: routePatch, tier: routeTier }: { patch?: string; tier?: TftBracket } = $props();
  const page = tftPage('tftAugments', () => ({ patch: routePatch, tier: routeTier }), { stats: true });
  const stats = $derived(page.stats);
  const data = $derived(stats?.data);
  $effect(() => {
    if (page.patch) page.sync({ name: 'tftAugments', patch: page.patch, tier: page.tier });
  });

  const base = $derived(data ? filterAugments(data.augments, tiers, query, nameOf, searchTextOf('augment')) : []);
  const rows = $derived(sortAugments(base.filter((a) => showSmall || a.ranked), sort));
  const smallHidden = $derived(showSmall ? 0 : base.filter((a) => !a.ranked).length);
  const tierOptions = AUGMENT_TIERS.map((v) => ({ value: v, label: '' }));
  /** Riot's match data has no augments at all: say so, not "no results". */
  const noAugments = $derived(Boolean(data?.missing.includes('augments')) && isRiotRegion(page.region));
  const notes = $derived([t('tft.augmentsPageNote')]);
  const PICKS = [
    { pick: 1 as const, key: 'tft.round21' },
    { pick: 2 as const, key: 'tft.round32' },
    { pick: 3 as const, key: 'tft.round42' },
  ];
</script>

<TftShell {page} title={t('tft.augmentsTitle')} fs={stats} {notes} notesOpen set={data?.set} empty={!data?.augments.length} emptyTitle={noAugments ? t('tft.noAugmentsRiot') : data?.missing.includes('rankings') ? t('tft.noRankings') : undefined} emptyHint={noAugments ? t('tft.noAugmentsRiotHint') : data?.missing.includes('rankings') ? t('tft.noRankingsHint') : undefined} onpatch={(p) => page.pick({ name: 'tftAugments', patch: p, tier: page.tier })} ontier={(b) => page.pick({ name: 'tftAugments', patch: page.patch, tier: b })}>
  {#snippet bar()}
    <TftChips label={t('tft.augTier')} multi options={tierOptions.map((o) => ({ ...o, label: t(`tft.augTier.${o.value}`) }))} selected={tiers} onchange={(v) => (tiers = v)} />
    <div class="w-sort"><Select label={t('tft.sortBy')} value={sort} options={(['place', 'share'] as const).map((s) => ({ value: s, label: t('tft.sortLabel', t(s === 'place' ? 'tft.sort.place' : 'tft.shareShort')) }))} onchange={(s) => (sort = s)} /></div>
    <label class="search">
      <Icon name="search" size={15} />
      <input class="field" bind:value={query} placeholder={t('tft.searchAugments')} aria-label={t('tft.searchAugments')} spellcheck="false" autocomplete="off" />
    </label>
    <span class="tg"><Toggle label={t('tft.showSmall')} checked={showSmall} onchange={(v) => (showSmall = v)} /><span class="tgl" title={t('tft.showSmallStatTip')}>{t('tft.showSmall')}</span></span>
  {/snippet}
  {#snippet children(d)}
    <div class="stbl">
      <div class="gt">
        <div class="sthead" role="row">
          <span class="h l">{t('tft.augment')}</span>
          <button class="h" class:on={sort === 'place'} title={t('tft.sortBy2', t('tft.avgPlace'))} onclick={() => (sort = 'place')}>{t('tft.avgPlace')}</button>
          <button class="h" class:on={sort === 'share'} title={t('tft.sortBy2', t('tft.shareShort'))} onclick={() => (sort = 'share')}>{t('tft.shareShort')}</button>
          {#each PICKS as p (p.pick)}<span class="h pcol" title={t('tft.pickTip2', t(p.key))}>{t(p.key)}</span>{/each}
          <span class="h">n</span>
        </div>
        {#each rows as a (a.augment)}
          <div class="sitem">
            <div class="srow static" class:small={!a.ranked} role="row">
              <span class="who">
                <TftIcon kind="augment" id={a.augment} size={32} round title="" />
                <span class="nm">
                  <b>{label('augment', a.augment)}</b>
                  <small class="tier {a.tier ?? 'none'}">{a.tier ? t(`tft.augTier.${a.tier}`) : ''}</small>
                  {#if refAugment(refData(), a.augment)?.text}<small class="atx">{plainRich(refAugment(refData(), a.augment)!.text!)}</small>{/if}
                  {#if !a.ranked}<span class="small-tag" title={t('tft.smallStatTip', num(a.n), num(d.floors.build))}>{t('tft.small')} · n {compact(a.n)}</span>{/if}
                </span>
              </span>
              <span class="num-c place" title={t('tft.placeTipStat', dec(a.avgPlace, 2), num(a.n))}><b>{dec(a.avgPlace, 2)}</b></span>
              <span class="num-c" title={t('tft.augShareTip', a.share == null ? '-' : (a.share * 100).toFixed(2))}><b>{a.share == null ? '-' : a.share < 0.0001 ? '<0.01%' : `${(a.share * 100).toFixed(a.share < 0.01 ? 2 : 1)}%`}</b></span>
              {#each PICKS as p (p.pick)}
                {@const pp = pickPlace(a, p.pick)}
                <span class="num-c pcol" title={pp ? t('tft.placeTipStat', dec(pp.avgPlace, 2), num(pp.n)) : t('tft.noPickData')}><b class:dimn={!pp}>{pp ? dec(pp.avgPlace, 2) : '-'}</b></span>
              {/each}
              <span class="num-c" title={t('tft.boardsTip', num(a.n))}><b class="nn">{compact(a.n)}</b></span>
            </div>
          </div>
        {:else}
          <div class="empty sempty"><h3>{t('tft.noMatchAugments')}</h3><p>{t('tft.noMatchHint')}</p></div>
        {/each}
        {#if refData()}<RefNote kind="augment" texts={[]} />{/if}
        {#if smallHidden > 0}<p class="sfoot">{t('tft.smallHiddenStat', smallHidden, num(d.floors.build))}</p>{/if}
      </div>
    </div>
  {/snippet}
</TftShell>

<style>
  .gt {
    --cols: minmax(220px, 1.4fr) 78px 60px 58px 58px 58px 60px;
    display: grid;
    gap: 3px;
  }
  .srow.static {
    cursor: default;
  }
  .srow.static:hover {
    background: var(--panel-2);
  }
  .tier {
    font-weight: 600 !important;
  }
  .nm small.atx {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    color: var(--text-3);
    font-size: 11.5px;
    line-height: 1.35;
    font-weight: 400 !important;
  }
  .tier.silver {
    color: var(--rar-silver) !important;
  }
  .tier.gold {
    color: var(--rar-gold) !important;
  }
  .tier.prismatic {
    color: var(--rar-prismatic) !important;
  }
  .dimn,
  .nn {
    color: var(--text-3);
    font-weight: 500 !important;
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
  @container (max-width: 640px) {
    .gt {
      --cols: minmax(150px, 1.3fr) 76px 56px 52px 52px 52px;
    }
    .gt :global(.sthead > :last-child),
    .gt :global(.srow > :last-child) {
      display: none;
    }
  }
</style>
