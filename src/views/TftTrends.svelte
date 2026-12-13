<script lang="ts" module>
  import type { HistoryKind, Span } from '../lib/tft-stats';

  let span = $state<Span | null>(null);
  let pickedKind = $state<HistoryKind>('units');
  let pickedId = $state('');
</script>

<script lang="ts">
  /**
   * TFT trends: the units and comps that rose or fell the most over 3, 7, 14 or 30 days (only spans the
   * daily history reaches back over), and a day-by-day chart of any comp or unit with patch changes marked.
   */
  import '../components/tft/tft.css';
  import Icon from '../components/Icon.svelte';
  import Segmented from '../components/Segmented.svelte';
  import Select from '../components/Select.svelte';
  import TftIcon from '../components/tft/TftIcon.svelte';
  import TftSeriesChart from '../components/tft/TftSeriesChart.svelte';
  import TftShell from '../components/tft/TftShell.svelte';
  import TftUnit from '../components/tft/TftUnit.svelte';
  import { day, dec, num } from '../lib/format';
  import { t } from '../lib/i18n.svelte';
  import { compName, isRiotRegion, ratePct, signed, type TftBracket, type TftHistory } from '../lib/tft';
  import { label, nameOf } from '../lib/tft.svelte';
  import { tftPage } from '../lib/tft-page.svelte';
  import { availableSpans, historyCoverage, movers, type Mover } from '../lib/tft-stats';

  let { tier: routeTier, kind: routeKind, id: routeId }: { tier?: TftBracket; kind?: HistoryKind; id?: string } = $props();
  const page = tftPage('tftTrends', () => ({ tier: routeTier }), { history: true, tier: true });
  const hist = $derived(page.history);
  const data = $derived(hist?.data);

  // The comps' names come from the tier file of the current patch (the history only has their ids).
  const compData = $derived(page.tierData?.data);
  const compLabel = (id: string) => {
    const c = compData?.comps.find((x) => x.id === id);
    return c ? compName(c, nameOf) : label('unit', id.split('~')[0]);
  };
  const nameFor = (kind: HistoryKind, id: string) => (kind === 'units' ? label('unit', id) : compLabel(id));

  const spans = $derived(availableSpans(data));
  const shown = $derived<Span | null>(spans.length ? (span && spans.includes(span) ? span : (spans.filter((s) => s <= 7).pop() ?? spans[0])) : null);
  const cov = (h: TftHistory | undefined, k: HistoryKind) => historyCoverage(h, k);
  const lists = $derived.by(() => {
    const out = {} as Record<HistoryKind, ReturnType<typeof movers>>;
    for (const k of ['units', 'comps'] as const) out[k] = shown ? movers(data, k, shown, k === 'units' ? 0.002 : 0) : null;
    return out;
  });

  const kind = $derived<HistoryKind>(routeKind ?? pickedKind);
  const ids = $derived.by(() => {
    if (!data) return [] as string[];
    const days = data.days.filter((d) => Object.keys(d[kind]).length);
    const last = days[days.length - 1];
    return last ? Object.keys(last[kind]).sort((a, b) => nameFor(kind, a).localeCompare(nameFor(kind, b))) : [];
  });
  const id = $derived(routeId && ids.includes(routeId) ? routeId : pickedId && ids.includes(pickedId) ? pickedId : (lists[kind]?.risers[0]?.id ?? ids[0] ?? ''));

  $effect(() => {
    if (!page.ready) return;
    page.sync({ name: 'tftTrends', tier: page.tier, kind, id: id || undefined });
  });
  function choose(k: HistoryKind, i: string) {
    pickedKind = k;
    pickedId = i;
    page.pick({ name: 'tftTrends', tier: page.tier, kind: k, id: i });
    document.getElementById('tft-trend-chart')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  const range = $derived(data?.from && data?.to ? t('tft.historyRange', day(data.from), day(data.to), data.days.length) : '');
  const notes = $derived(range ? [range] : []);
  const PER = 6;
</script>

<TftShell {page} title={t('tft.trendsTitle')} fs={hist} {notes} notesOpen through={data?.to ?? undefined} showPatch={false} empty={!data?.days.length} emptyTitle={t('tft.historyEmpty')} emptyHint={t('tft.historyEmptyHint')} missingTitle={isRiotRegion(page.region) ? t('tft.noHistoryRiot') : undefined} missingHint={isRiotRegion(page.region) ? t('tft.noHistoryRiotHint') : undefined} ontier={(b) => page.pick({ name: 'tftTrends', tier: b })}>
  {#snippet bar()}
    {#if spans.length}
      <Segmented label={t('tft.span')} value={shown ?? spans[0]} options={spans.map((s) => ({ value: s, label: t('tft.spanDays', s) }))} onchange={(s) => (span = s)} />
    {/if}
  {/snippet}
  {#snippet children(h)}
    <section class="panel" id="tft-trend-chart">
      <div class="ctl">
        <Segmented label={t('tft.trendKind')} value={kind} options={[{ value: 'units' as const, label: t('tft.unitsShort') }, { value: 'comps' as const, label: t('tft.compsShort') }]} onchange={(k) => choose(k, '')} />
        <div class="pick"><Select label={t('tft.trendPick')} value={id} options={ids.map((i) => ({ value: i, label: nameFor(kind, i) }))} onchange={(i) => choose(kind, i)} disabled={!ids.length} /></div>
        {#if id}<span class="cur">{#if kind === 'units'}<TftUnit id={id} size={28} title="" bare />{/if}<b>{nameFor(kind, id)}</b></span>{/if}
      </div>
      {#if id}
        <TftSeriesChart history={h} {kind} {id} height={170} title={nameFor(kind, id)} />
      {:else}
        <p class="tft-note">{t('tft.trendNone')}</p>
      {/if}
    </section>

    {#if !spans.length}
      <div class="tft-empty"><b>{t('tft.trendsShort')}</b>{t('tft.trendsShortHint', h.from ? day(h.from) : '-')}</div>
    {:else}
      <div class="cols">
        {#each ['units', 'comps'] as const as k (k)}
          {@const l = lists[k]}
          {@const c = cov(h, k)}
          <section class="col">
            <h3 class="tft-h">{k === 'units' ? t('tft.unitsShort') : t('tft.compsShort')}<small>{shown ? t('tft.moversNote', t('tft.spanDays', shown)) : ''}</small></h3>
            {#if !l}
              <div class="tft-empty">
                <b>{t('tft.kindShort', k === 'units' ? t('tft.unitsShort') : t('tft.compsShort'))}</b>
                {c ? t('tft.kindShortHint', day(c.from), c.days, shown ?? 3) : t('tft.trendNone')}
              </div>
            {:else}
              {#each [{ key: 'risers', rows: l.risers }, { key: 'fallers', rows: l.fallers }] as g (g.key)}
                <h4 class="sub">{g.key === 'risers' ? t('tft.risers') : t('tft.fallers')}<small>{t('tft.moversRange', day(l.from), day(l.to))}</small></h4>
                {#snippet mrow(m: Mover)}
                  <button class="mv" class:sel={kind === k && id === m.id} onclick={() => choose(k, m.id)} title={t('tft.showChart')}>
                    {#if k === 'units'}<TftUnit id={m.id} size={26} title="" bare />{:else}<TftIcon kind="unit" id={m.id.split('~')[0]} size={26} title="" />{/if}
                    <span class="nm">{nameFor(k, m.id)}{#if m.patchChange}<small title={t('tft.acrossPatchTip')}>{t('tft.acrossPatch')}</small>{/if}</span>
                    <span class="rng num">{dec(m.from, 2)} &rarr; {dec(m.to, 2)}</span>
                    <span class="chg num {m.delta < 0 ? 'better' : 'worse'}" title={t('tft.changeTip')}>{m.delta < 0 ? '▲' : '▼'} {signed(m.delta)}</span>
                    <span class="pl num" title={t('tft.playRate')}>{m.playTo == null ? '' : `${ratePct(m.playTo)}%`}</span>
                  </button>
                {/snippet}
                {#each g.rows.slice(0, PER) as m (m.id)}{@render mrow(m)}{:else}<p class="tft-note">{t('tft.noMovers')}</p>{/each}
              {/each}
            {/if}
          </section>
        {/each}
      </div>
      <p class="tft-note foot">{t('tft.trendsNote')}</p>
    {/if}
  {/snippet}
</TftShell>

<style>
  .panel {
    display: grid;
    gap: 10px;
    margin-top: 12px;
    padding: 12px 14px;
    background: var(--panel);
    border-radius: var(--r-lg);
  }
  .ctl {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
  }
  .pick {
    width: 260px;
    max-width: 100%;
  }
  .cur {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font: 600 14px var(--font-score);
  }
  .cols {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(380px, 1fr));
    gap: 8px;
    margin-top: 10px;
  }
  .col {
    display: grid;
    gap: 3px;
    align-content: start;
    padding: 12px 14px;
    background: var(--panel);
    border-radius: var(--r-lg);
  }
  .col .tft-h {
    margin: 0 0 2px;
  }
  .sub {
    margin: 8px 0 2px;
    font: 600 12.5px var(--font-ui);
    color: var(--text-2);
  }
  .sub small {
    margin-left: 6px;
    font-weight: 500;
    color: var(--text-3);
  }
  .mv {
    display: grid;
    grid-template-columns: 26px minmax(0, 1fr) auto 64px 46px;
    align-items: center;
    gap: 8px;
    padding: 4px 6px;
    border-radius: var(--r-md);
    text-align: left;
    color: inherit;
  }
  .mv:hover,
  .mv.sel {
    background: var(--panel-2);
  }
  .mv.sel {
    box-shadow: inset 2px 0 0 var(--you);
  }
  .nm {
    font: 600 13px var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .nm small {
    margin-left: 6px;
    font-weight: 500;
    font-size: 10.5px;
    color: var(--warn);
  }
  .num {
    font-family: var(--font-score);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    text-align: right;
    font-size: 12.5px;
  }
  .rng {
    color: var(--text-2);
  }
  .pl {
    color: var(--text-3);
  }
  .chg.better {
    color: var(--win);
  }
  .chg.worse {
    color: var(--death);
  }
  .foot {
    padding: 10px 2px 0;
    max-width: 96ch;
  }
</style>
