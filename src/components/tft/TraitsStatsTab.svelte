<script lang="ts">
  /** The comp's traits and minor traits, and its numbers in each rank bracket (the others load when this tab opens). */
  import TftSeriesChart from './TftSeriesChart.svelte';
  import TftTraitChip from './TftTraitChip.svelte';
  import { dec, num } from '../../lib/format';
  import { untrack } from 'svelte';
  import { t } from '../../lib/i18n.svelte';
  import { ratePct, TFT_TIERS, type TftBracket, type TftComp } from '../../lib/tft';
  import { currentRegion, entryOf, historyState, label, loadHistory, loadTier, sectionOn, tierState } from '../../lib/tft.svelte';

  let { comp, patch, tier }: { comp: TftComp; patch: string; tier: TftBracket } = $props();

  const region = $derived(currentRegion());
  const brackets = $derived(TFT_TIERS.filter((b) => entryOf(patch, region, b)));
  $effect(() => {
    const r = region;
    for (const b of brackets) untrack(() => loadTier(patch, r, b));
  });

  $effect(() => {
    const r = region;
    if (sectionOn('trends')) untrack(() => loadHistory(r, tier));
  });
  const hist = $derived(historyState(region, tier));

  const minor = $derived.by(() => {
    const seen = new Map<string, { trait: (typeof comp.traits)[number]; builds: number }>();
    for (const b of comp.builds)
      for (const tr of b.minorTraits) {
        const e = seen.get(tr.id);
        if (e) e.builds++;
        else seen.set(tr.id, { trait: tr, builds: 1 });
      }
    return [...seen.values()].sort((a, b) => b.builds - a.builds);
  });

  const row = (b: TftBracket) => {
    const s = tierState(patch, region, b);
    if (!s || s.status === 'loading') return { kind: 'loading' as const };
    if (s.status !== 'ok' || !s.data) return { kind: 'error' as const };
    const c = b === tier ? comp : s.data.comps.find((x) => x.id === comp.id);
    return c ? { kind: 'comp' as const, c, boards: s.data.boards } : { kind: 'missing' as const };
  };
</script>

<section class="tft-sect">
  <h4 class="tft-h">{t('tft.traits')}</h4>
  <table class="tt">
    <thead><tr><th>{t('tft.trait')}</th><th>{t('tft.units')}</th><th>{t('tft.breakpoint')}</th></tr></thead>
    <tbody>
      {#each comp.traits as tr (tr.id)}
        <tr>
          <td class="who"><TftTraitChip trait={tr} size={18} count={false} />{label('trait', tr.id)}</td>
          <td>{tr.count}</td>
          <td class="dim" title={t('tft.stepTip', tr.step, tr.steps)}>{tr.breakpoint} · {tr.step}/{tr.steps}</td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if minor.length}
    <h4 class="tft-h minor">{t('tft.minorTraits')}<small>{t('tft.minorNote')}</small></h4>
    <table class="tt">
      <tbody>
        {#each minor as m (m.trait.id)}
          <tr>
            <td class="who"><TftTraitChip trait={m.trait} size={18} count={false} />{label('trait', m.trait.id)}</td>
            <td>{m.trait.count}</td>
            <td class="dim">{t('tft.inBuilds', m.builds, comp.builds.length)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>

<section class="tft-sect">
  <h4 class="tft-h">{t('tft.byBracket')}<small>{t('tft.byBracketNote')}</small></h4>
  <table class="tt">
    <thead>
      <tr><th>{t('tft.bracket')}</th><th>{t('tft.avgPlace')}</th><th>{t('tft.top4')}</th><th>{t('tft.win')}</th><th>{t('tft.playRate')}</th><th>n</th></tr>
    </thead>
    <tbody>
      {#each brackets as b (b)}
        {@const r = row(b)}
        <tr class:cur={b === tier}>
          <td class="bk">{t(`tft.tier.${b}`)}</td>
          {#if r.kind === 'comp'}
            <td title={t('tft.placeTip', dec(r.c.avgPlace, 2), dec(r.c.ci95, 2), num(r.c.boards))}>{dec(r.c.avgPlace, 2)}<small class="dim">±{dec(r.c.ci95, 2)}</small></td>
            <td title={t('tft.top4Tip', ratePct(r.c.top4), num(r.c.boards))}>{ratePct(r.c.top4)}%</td>
            <td title={t('tft.winTip', ratePct(r.c.top1), num(r.c.boards))}>{ratePct(r.c.top1)}%</td>
            <td title={t('tft.playTip', ratePct(r.c.playRate), num(r.c.boards))}>{ratePct(r.c.playRate)}%</td>
            <td title={t('tft.boardsTip', num(r.c.boards))}>{num(r.c.boards)}{#if !r.c.ranked}<small class="dim"> · {t('tft.small')}</small>{/if}</td>
          {:else}
            <td class="dim msg" colspan="5">
              {#if r.kind === 'loading'}{t('common.loading')}{:else if r.kind === 'missing'}{t('tft.notInBracket')}{:else}{t('tft.bracketFailed')}{/if}
            </td>
          {/if}
        </tr>
      {/each}
    </tbody>
  </table>
</section>

{#if sectionOn('trends') && hist?.data}
  <section class="tft-sect">
    <h4 class="tft-h">{t('tft.byDate')}<small>{t('tft.byDateNote')}</small></h4>
    <TftSeriesChart history={hist.data} kind="comps" id={comp.id} height={120} />
  </section>
{/if}

<style>
  .minor {
    margin-top: 10px;
  }
  .bk {
    font: 600 13px var(--font-ui) !important;
  }
  tr.cur .bk {
    color: var(--you);
  }
  .msg {
    text-align: left !important;
    font-family: var(--font-ui) !important;
    font-weight: 500 !important;
  }
  small {
    margin-left: 3px;
    font-size: 10.5px;
  }
</style>
