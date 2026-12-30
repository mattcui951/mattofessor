<script lang="ts">
  /** A sample history row and live row in the current layout, and in the one the page opened with. */
  import MatchRow from './MatchRow.svelte';
  import PlayerRow from './PlayerRow.svelte';
  import { t } from '../lib/i18n.svelte';
  import { matchDensity, matchStyle, matchText } from '../lib/matchLayout';
  import { sampleGame, samplePerf, sampleSlot } from '../lib/matchSample';
  import { app } from '../lib/state.svelte';
  import type { MatchDensity, MatchText } from '../lib/types';

  type Layout = { matchText: MatchText; matchDensity: MatchDensity };
  const now = $derived<Layout>({ matchText: matchText(app.settings?.matchText), matchDensity: matchDensity(app.settings?.matchDensity) });
  let before = $state.raw<Layout | null>(null);
  $effect.pre(() => {
    if (app.settings) before ??= now;
  });
  const changed = $derived(before && (before.matchText !== now.matchText || before.matchDensity !== now.matchDensity));
</script>

{#snippet block(id: 'now' | 'before', layout: Layout)}
  <div class="state" data-state={id}>
    <h4>{t(`matchLayout.${id}`, t(`matchLayout.${layout.matchText}`), t(`matchLayout.${layout.matchDensity}`))}</h4>
    <span class="label">{t('profile.history')}</span>
    <div style={matchStyle(layout)} data-density={layout.matchDensity}>
      <MatchRow g={sampleGame} puuid="sample" perf={samplePerf} onprofile={() => {}} />
    </div>
    <span class="label">{t('live.title')}</span>
    <div class="teams-limit" style={matchStyle(layout)} data-density={layout.matchDensity}>
      <PlayerRow slot={sampleSlot} />
    </div>
  </div>
{/snippet}

<div class="match-preview" role="img" aria-label={t('matchLayout.preview')}>
  <div class="states" inert>
    {@render block('now', now)}
    {#if changed && before}{@render block('before', before)}{/if}
  </div>
</div>

<style>
  /* Wider than the page's column (a narrow preview would show the narrow-window layout): the
     free width of the page up to 1560px, the column's 28px left on both sides. */
  .match-preview {
    width: min(1560px, 100cqw - 56px);
    margin-top: 8px; /* more room above the "Now" heading than under it */
  }
  .states {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
  }
  .state {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  h4 {
    font-size: 13px;
  }
  .label {
    font-size: 12px;
    color: var(--text-3);
  }
</style>
