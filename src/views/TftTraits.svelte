<script lang="ts" module>
  let sort = $state<'place' | 'playRate' | 'name'>('place');
  let query = $state('');
</script>

<script lang="ts">
  /**
   * TFT traits: each trait with its breakpoints (in their style colours) and the average place, top 4,
   * top 1, play rate and boards of each. The numbers are rolled up from the listed comps' main traits
   * only (about two in five boards), which the page says. Riot regions count every board.
   */
  import '../components/tft/tft.css';
  import Icon from '../components/Icon.svelte';
  import Select from '../components/Select.svelte';
  import RichText from '../components/RichText.svelte';
  import RefNote from '../components/tft/ref/RefNote.svelte';
  import TftIcon from '../components/tft/TftIcon.svelte';
  import TftShell from '../components/tft/TftShell.svelte';
  import TftStyleChip from '../components/tft/TftStyleChip.svelte';
  import TftUnit from '../components/tft/TftUnit.svelte';
  import { compact, dec, num } from '../lib/format';
  import { t } from '../lib/i18n.svelte';
  import { ratePct, type TftBracket, type TftSet, type TftTraitStat } from '../lib/tft';
  import { label, nameOf, refData } from '../lib/tft.svelte';
  import { refTrait, textMatches, refSearchText } from '../lib/tft-ref';
  import { tftPage } from '../lib/tft-page.svelte';
  import { bestTraitPlace, traitBoards } from '../lib/tft-stats';

  let { patch: routePatch, tier: routeTier }: { patch?: string; tier?: TftBracket } = $props();
  const page = tftPage('tftTraits', () => ({ patch: routePatch, tier: routeTier }), { stats: true, set: true });
  const stats = $derived(page.stats);
  const data = $derived(stats?.data);
  const set = $derived(page.set?.data);
  $effect(() => {
    if (page.patch) page.sync({ name: 'tftTraits', patch: page.patch, tier: page.tier });
  });

  const rows = $derived.by(() => {
    if (!data) return [];
    const w = query.toLowerCase().split(/\s+/).filter(Boolean);
    const list = data.traits.filter((tr) => {
      const n = (nameOf('trait', tr.trait) || tr.trait).toLowerCase();
      return w.every((x) => n.includes(x)) || textMatches(w, n, ...refSearchText('trait', refTrait(refData(), tr.trait)));
    });
    const by = {
      place: (a: TftTraitStat, b: TftTraitStat) => bestTraitPlace(a) - bestTraitPlace(b) || traitBoards(b) - traitBoards(a),
      playRate: (a: TftTraitStat, b: TftTraitStat) => traitBoards(b) - traitBoards(a),
      name: (a: TftTraitStat, b: TftTraitStat) => label('trait', a.trait).localeCompare(label('trait', b.trait)),
    }[sort];
    return [...list].sort((a, b) => {
      const c = by(a, b);
      return Number.isNaN(c) ? traitBoards(b) - traitBoards(a) : c;
    });
  });

  /** The breakpoints to show: the set's (so a missing one reads as no data), else the ones with numbers. */
  function levelsOf(tr: TftTraitStat, s: TftSet | undefined) {
    const have = new Map(tr.levels.map((l) => [l.count, l]));
    const setBps = s?.traits.find((x) => x.trait === tr.trait)?.breakpoints ?? [];
    const counts = [...new Set([...setBps.map((b) => b.count), ...tr.levels.map((l) => l.count)])].sort((a, b) => a - b);
    return counts.map((count) => ({ count, style: have.get(count)?.style ?? setBps.find((b) => b.count === count)?.style ?? null, stat: have.get(count) }));
  }
  const ref = (id: string) => refTrait(refData(), id);
  /** A step's text; none when it is the trait's own description (a one-step trait). */
  const bpText = (id: string, count: number) => {
    const r = ref(id);
    const b = r?.breakpoints?.find((x) => x.count === count)?.text;
    return b && !(r!.breakpoints!.length === 1 && b === r!.text) ? b : '';
  };
  const unitsOf = (tr: string, s: TftSet | undefined) =>
    (s?.units ?? [])
      .filter((u) => u.traits.includes(tr))
      .sort((a, b) => a.cost - b.cost || label('unit', a.unit).localeCompare(label('unit', b.unit)));
  const riot = $derived(data?.source === 'riot');
  const notes = $derived([t(riot ? 'tft.traitsNoteRiot' : 'tft.traitsNote')]);
</script>

<TftShell {page} title={t('tft.traitsTitle')} fs={stats} {notes} notesOpen set={data?.set} empty={!data?.traits.length} emptyTitle={data?.missing.includes('rankings') ? t('tft.noRankings') : undefined} emptyHint={data?.missing.includes('rankings') ? t('tft.noRankingsHint') : undefined} onpatch={(p) => page.pick({ name: 'tftTraits', patch: p, tier: page.tier })} ontier={(b) => page.pick({ name: 'tftTraits', patch: page.patch, tier: b })}>
  {#snippet bar()}
    <div class="w-sort"><Select label={t('tft.sortBy')} value={sort} options={(['place', 'playRate', 'name'] as const).map((s) => ({ value: s, label: t('tft.sortLabel', t(s === 'name' ? 'tft.sortName' : `tft.sort.${s}`)) }))} onchange={(s) => (sort = s)} /></div>
    <label class="search">
      <Icon name="search" size={15} />
      <input class="field" bind:value={query} placeholder={t('tft.searchTraits')} aria-label={t('tft.searchTraits')} spellcheck="false" autocomplete="off" />
    </label>
  {/snippet}
  {#snippet children(d)}
    <div class="cards">
      {#each rows as tr (tr.trait)}
        <section class="card">
          <header>
            <TftIcon kind="trait" id={tr.trait} size={28} title="" />
            <b>{label('trait', tr.trait)}</b>
            <span class="us">{#each unitsOf(tr.trait, set) as u (u.unit)}<TftUnit id={u.unit} size={22} title="" bare />{/each}</span>
          </header>
          {#if ref(tr.trait)?.text}
            <div class="desc"><RichText text={ref(tr.trait)!.text!} /></div>
          {/if}
          <table class="tt">
            <thead><tr><th>{t('tft.breakpoint')}</th><th>{t('tft.avgPlace')}</th><th>{t('tft.top4')}</th><th>{t('tft.win')}</th><th>{t('tft.playRate')}</th><th>{t('tft.boards')}</th></tr></thead>
            <tbody>
              {#each levelsOf(tr, set) as l (l.count)}
                {@const s = l.stat}
                <tr class:dimr={!s || !s.ranked}>
                  <td class="who"><TftStyleChip count={l.count} style={l.style} />{#if s && !s.ranked}<span class="small-tag" title={t('tft.smallStatTip', num(s.boards), num(d.floors.build))}>{t('tft.small')}</span>{/if}</td>
                  {#if s}
                    <td title={t('tft.placeTipStat', dec(s.avgPlace, 2), num(s.boards))}>{dec(s.avgPlace, 2)}</td>
                    <td title={t('tft.top4Tip', ratePct(s.top4), num(s.boards))}>{ratePct(s.top4)}%</td>
                    <td title={t('tft.winTip', ratePct(s.top1), num(s.boards))}>{ratePct(s.top1)}%</td>
                    <td title={t(riot ? 'tft.playTipTraitRiot' : 'tft.playTipTrait', s.playRate == null ? '-' : ratePct(s.playRate))}>{s.playRate == null ? '-' : `${ratePct(s.playRate)}%`}</td>
                    <td title={t('tft.boardsTip', num(s.boards))}>{compact(s.boards)}</td>
                  {:else}
                    <td class="dim msg" colspan="5">{t('tft.noBreakpointData')}</td>
                  {/if}
                </tr>
              {#if bpText(tr.trait, l.count)}<tr class="bptx"><td colspan="6"><RichText text={bpText(tr.trait, l.count)} /></td></tr>{/if}
              {/each}
            </tbody>
          </table>
          {#if ref(tr.trait)}<RefNote kind="trait" texts={[ref(tr.trait)?.text, ...(ref(tr.trait)?.breakpoints ?? []).map((b) => b.text)]} />{/if}
        </section>
      {:else}
        <div class="empty sempty"><h3>{t('tft.noMatchTraits')}</h3><p>{t('tft.noMatchHint')}</p></div>
      {/each}
    </div>
  {/snippet}
</TftShell>

<style>
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(400px, 1fr));
    gap: 8px;
    padding-top: 10px;
  }
  .card {
    display: grid;
    gap: 6px;
    align-content: start;
    min-width: 0;
    padding: 10px 14px 8px;
    background: var(--panel);
    border-radius: var(--r-lg);
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  header b {
    font: 600 14px var(--font-score);
    flex: none;
  }
  .us {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-left: auto;
    justify-content: flex-end;
  }
  .dimr {
    opacity: 0.6;
  }
  .desc {
    padding-bottom: 2px;
  }
  .tt :global(tr.bptx td) {
    padding: 0 8px 7px 8px;
    text-align: left;
  }
  .tt :global(tr.bptx) :global(.rich) {
    font-size: 12px;
    color: var(--text-3);
  }
  .msg {
    text-align: left !important;
    font-family: var(--font-ui) !important;
    font-weight: 500 !important;
  }
</style>
