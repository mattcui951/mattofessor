<script lang="ts">
  /**
   * A unit's or comp's average place and play rate day by day, with the patch changes marked.
   * Fewer than three days of history is said plainly instead of drawing a line.
   */
  import TrendChart from '../TrendChart.svelte';
  import { dec, day } from '../../lib/format';
  import { i18n, t } from '../../lib/i18n.svelte';
  import { locale } from '../../lib/locales';
  import { ratePct, series, type TftHistory } from '../../lib/tft';
  import { patchBoundaries } from '../../lib/tft-stats';

  let { history, kind, id, height = 130, title = '' }: { history: TftHistory | undefined; kind: 'units' | 'comps'; id: string; height?: number; title?: string } = $props();

  const place = $derived(history ? series(history, kind, id, 0) : []);
  const play = $derived(history ? series(history, kind, id, 1) : []);
  const short = (d: string) => new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).toLocaleDateString(locale(i18n.lang).tag, { month: 'numeric', day: 'numeric' });
  const marks = (s: { patch: string }[]) => patchBoundaries(s).map((b) => ({ index: b.index, label: b.patch }));
  const pts = (s: typeof place, f: (v: number) => string, what: string) =>
    s.map((p) => ({ label: short(p.date), value: p.value, hover: { title: `${what}: ${f(p.value)}`, sub: day(p.date), stats: [{ label: t('tft.patch'), value: p.patch }] }}));
  const enough = $derived(place.length >= 3);
</script>

{#if !history || place.length === 0}
  <p class="tft-note">{t('tft.trendNone')}</p>
{:else if !enough}
  <p class="tft-note">{t('tft.trendShort', day(place[0].date), place.length, dec(place[place.length - 1].value, 2))}</p>
{:else}
  <div class="pair">
    <div class="one">
      <h5 class="tft-h">{title || t('tft.avgPlace')}<small>{t('tft.betterUp')}</small></h5>
      <TrendChart points={pts(place, (v) => dec(v, 2), t('tft.avgPlace'))} fmt={(v) => dec(v, 2)} invert {height} marks={marks(place)} name={t('tft.avgPlace')} />
    </div>
    {#if play.length >= 3}
      <div class="one">
        <h5 class="tft-h">{t('tft.playRate')}</h5>
        <TrendChart points={pts(play, (v) => `${ratePct(v)}%`, t('tft.playRate'))} fmt={(v) => `${ratePct(v)}%`} {height} marks={marks(play)} name={t('tft.playRate')} />
      </div>
    {/if}
  </div>
  <p class="tft-note">{t('tft.trendDays', place.length, day(place[0].date), day(place[place.length - 1].date))}</p>
{/if}

<style>
  .pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 6px 20px;
  }
  .one {
    min-width: 0;
  }
  .tft-h {
    margin-bottom: 2px;
  }
</style>
