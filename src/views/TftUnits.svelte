<script lang="ts" module>
  import type { StatSort } from '../lib/tft-stats';

  // What the page shows, kept while the app runs: back to this page lands on the same filters.
  let sort = $state<StatSort>('place');
  let query = $state('');
  let costs = $state<number[]>([]);
  let showSmall = $state(false);
</script>

<script lang="ts">
  /**
   * TFT units: every unit of the set with its average place, top 4, top 1, play rate and change since
   * the last patch, the items it holds most, and a detail under the row opened (best items, builds, the
   * comps it is in, its trend, and the Item Assistant). Numbers are CN (Tencent), where boards are estimates, or a Riot region, where they are counts.
   */
  import '../components/tft/tft.css';
  import Icon from '../components/Icon.svelte';
  import Select from '../components/Select.svelte';
  import Toggle from '../components/Toggle.svelte';
  import TftChips from '../components/tft/TftChips.svelte';
  import TftIcon from '../components/tft/TftIcon.svelte';
  import TftShell from '../components/tft/TftShell.svelte';
  import TftUnit from '../components/tft/TftUnit.svelte';
  import TftUnitDetail from '../components/tft/TftUnitDetail.svelte';
  import { compact, dec, num } from '../lib/format';
  import { t } from '../lib/i18n.svelte';
  import { COST_COLOR, ratePct, ratesAreBoards, signed, type TftBracket, type TftStats } from '../lib/tft';
  import { label, nameOf } from '../lib/tft.svelte';
  import { tftPage } from '../lib/tft-page.svelte';
  import { refTip, searchTextOf } from '../lib/tft-tip.svelte';
  import { focusTip } from '../lib/hover.svelte';
  import { changeDir, costsOf, filterUnits, sortStats, STAT_SORTS } from '../lib/tft-stats';
  import { tick } from 'svelte';

  let { patch: routePatch, tier: routeTier, unit: openId }: { patch?: string; tier?: TftBracket; unit?: string } = $props();
  const page = tftPage('tftUnits', () => ({ patch: routePatch, tier: routeTier }), { stats: true, set: true, history: true, tier: true });

  const stats = $derived(page.stats);
  const data = $derived(stats?.data);
  $effect(() => {
    if (page.patch) page.sync({ name: 'tftUnits', patch: page.patch, tier: page.tier, unit: openId });
  });

  const rows = $derived.by(() => {
    if (!data) return [];
    const list = filterUnits(data.units, costs, query, nameOf, searchTextOf('unit')).filter((u) => showSmall || u.ranked || u.unit === openId);
    return sortStats(list, sort);
  });
  const smallHidden = $derived(data && !showSmall ? filterUnits(data.units, costs, query, nameOf, searchTextOf('unit')).filter((u) => !u.ranked && u.unit !== openId).length : 0);
  const costOptions = $derived(data ? costsOf(data.units).map((c) => ({ value: c, label: String(c), hint: t('tft.costN', c) })) : []);

  async function toggle(id: string) {
    const opening = openId !== id;
    page.pick({ name: 'tftUnits', patch: page.patch, tier: page.tier, unit: opening ? id : undefined });
    if (opening) {
      await tick();
      document.getElementById(`tft-u-${CSS.escape(id)}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }
  /** Riot's play rate is a share of boards and its boards are counts; Tencent's is a share of appearances and its boards estimates. */
  const exact = $derived(ratesAreBoards(data, 'units'));
  const notes = $derived([t(exact ? 'tft.unitsNoteBoards' : 'tft.unitsNote')]);
  /** Parts the source did not answer; Riot's files never have augments, and the Augments page says so. */
  const missing = (d: TftStats) => d.missing.filter((m) => m !== 'rankings' && !(d.source === 'riot' && m === 'augments'));

  const COLS: { s: StatSort; key: string; tip: string }[] = [
    { s: 'place', key: 'tft.avgPlace', tip: 'tft.sortBy2' },
    { s: 'top4', key: 'tft.top4', tip: 'tft.sortBy2' },
    { s: 'top1', key: 'tft.win', tip: 'tft.winTip2' },
    { s: 'playRate', key: 'tft.playShort', tip: 'tft.sortBy2' },
    { s: 'change', key: 'tft.change', tip: 'tft.sortBy2' },
  ];
  const sortLabel = (s: StatSort) => t(`tft.sort.${s}`);
</script>

<TftShell {page} title={t('tft.unitsTitle')} fs={stats} {notes} set={data?.set} empty={!data?.units.length} emptyTitle={data?.missing.includes('rankings') ? t('tft.noRankings') : undefined} emptyHint={data?.missing.includes('rankings') ? t('tft.noRankingsHint') : undefined} onpatch={(p) => page.pick({ name: 'tftUnits', patch: p, tier: page.tier })} ontier={(b) => page.pick({ name: 'tftUnits', patch: page.patch, tier: b })}>
  {#snippet bar()}
    <TftChips label={t('tft.cost')} multi options={costOptions} selected={costs} onchange={(v) => (costs = v)} />
    <div class="w-sort"><Select label={t('tft.sortBy')} value={sort} options={STAT_SORTS.map((s) => ({ value: s, label: t('tft.sortLabel', sortLabel(s)) }))} onchange={(s) => (sort = s)} /></div>
    <label class="search">
      <Icon name="search" size={15} />
      <input class="field" bind:value={query} placeholder={t('tft.searchUnits')} aria-label={t('tft.searchUnits')} spellcheck="false" autocomplete="off" />
    </label>
    <span class="tg"><Toggle label={t('tft.showSmall')} checked={showSmall} onchange={(v) => (showSmall = v)} /><span class="tgl" title={t('tft.showSmallStatTip')}>{t('tft.showSmall')}</span></span>
  {/snippet}
  {#snippet children(d)}
    {#if missing(d).length}<p class="warn-line"><Icon name="warn" size={14} />{t(d.source === 'riot' ? 'tft.partMissingRiot' : 'tft.partMissing', missing(d).join(', '))}</p>{/if}
    <div class="stbl">
      <div class="gt">
        <div class="sthead" role="row">
          <span class="h l">{t('tft.unit')}</span>
          <span class="h l tcol">{t('tft.traits')}</span>
          <span class="h l icol">{t('tft.itemsHeld')}</span>
          {#each COLS as c (c.s)}
            <button class="h" class:on={sort === c.s} title={c.s === 'top1' ? t('tft.winTip2') : t('tft.sortBy2', t(c.key))} onclick={() => (sort = c.s)}>{t(c.key)}</button>
          {/each}
        </div>
        {#each rows as u (u.unit)}
          {@const dir = changeDir(u.change)}
          {@const n = u.boards == null ? '' : num(u.boards)}
          <div class="sitem" id={`tft-u-${u.unit}`}>
            <button class="srow" class:open={openId === u.unit} class:small={!u.ranked} aria-expanded={openId === u.unit} aria-label={label('unit', u.unit)} use:focusTip={() => refTip('unit', u.unit)} onclick={() => toggle(u.unit)}>
              <span class="who">
                <TftUnit id={u.unit} size={32} title="" bare />
                <span class="nm">
                  <b>{label('unit', u.unit)}</b>
                  <small class="cost" style="--c:{COST_COLOR[u.cost] ?? 'var(--seam-strong)'}"><i></i>{t('tft.costN', u.cost)}</small>
                  {#if !u.ranked}<span class="small-tag" title={t('tft.smallStatTip', n || '?', num(d.floors.build))}>{t('tft.small')}{u.boards != null ? ` · n ${compact(u.boards)}` : ''}</span>{/if}
                </span>
              </span>
              <span class="mid tcol">
                {#each u.traits.slice(0, 3) as tr (tr)}<span class="tr" title={label('trait', tr)}><TftIcon kind="trait" id={tr} size={16} title="" />{label('trait', tr)}</span>{/each}
              </span>
              <span class="mid icol">
                {#each u.items.slice(0, 3) as it (it.item)}<span title={t('tft.unitItemTip', label('item', it.item), ratePct(it.share), dec(it.avgPlace, 2), num(it.n))}><TftIcon kind="item" id={it.item} size={22} title="" /></span>{/each}
              </span>
              <span class="num-c place" title={t('tft.placeTipStat', dec(u.avgPlace, 2), n || '?')}><b>{dec(u.avgPlace, 2)}</b></span>
              <span class="num-c" title={t('tft.top4Tip', ratePct(u.top4), n || '?')}><b>{ratePct(u.top4)}%</b></span>
              <span class="num-c" title={t('tft.winTip', ratePct(u.top1), n || '?')}><b>{ratePct(u.top1)}%</b></span>
              <span class="num-c" title={t(exact ? 'tft.playTipUnitBoards' : 'tft.playTipUnit', ratePct(u.playRate), n || '?')}><b>{ratePct(u.playRate)}%</b>{#if u.boards != null}<small>{exact ? '' : '~'}{compact(u.boards)}</small>{/if}</span>
              <span class="num-c chg {dir}" title={dir === 'none' ? t('tft.changeNone') : t('tft.changeTip')}>
                <b>{dir === 'better' ? '▲' : dir === 'worse' ? '▼' : ''} {u.change == null ? '-' : signed(u.change)}</b>
              </span>
            </button>
            {#if openId === u.unit}<TftUnitDetail unit={u} data={d} patch={page.patch} tier={page.tier} {exact} />{/if}
          </div>
        {:else}
          <div class="empty sempty"><h3>{t('tft.noMatchUnits')}</h3><p>{t('tft.noMatchHint')}</p></div>
        {/each}
        {#if smallHidden > 0}<p class="sfoot">{t('tft.smallHiddenStat', smallHidden, num(d.floors.build))}</p>{/if}
      </div>
    </div>
  {/snippet}
</TftShell>

<style>
  .gt {
    --cols: minmax(170px, 1.1fr) minmax(0, 1fr) 84px 76px 56px 52px 62px 72px;
    display: grid;
    gap: 3px;
  }
  .tr {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    max-width: 100%;
    height: 22px;
    padding: 0 6px 0 3px;
    border-radius: var(--r-md);
    background: var(--panel-3);
    color: var(--text-2);
    font: 500 11.5px var(--font-ui);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .icol {
    gap: 2px !important;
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
  @container (max-width: 820px) {
    .gt {
      --cols: minmax(150px, 1.2fr) 84px 74px 54px 50px 60px 68px;
    }
    .tcol {
      display: none;
    }
  }
  @container (max-width: 625px) {
    .gt {
      --cols: minmax(0, 1fr) 74px 54px 50px 60px 68px;
    }
    .icol {
      display: none;
    }
  }
</style>
