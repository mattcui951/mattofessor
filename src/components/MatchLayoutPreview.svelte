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
    <div class="history" style={matchStyle(layout)} data-density={layout.matchDensity}>
      <MatchRow g={sampleGame} puuid="sample" own perf={samplePerf} onprofile={() => {}} />
    </div>
    <span class="label">{t('live.title')}</span>
    <div class="live">
      <div class="teams-limit" style={matchStyle(layout)} data-density={layout.matchDensity}>
        <div class="live-columns">
          <div class="live-column"><PlayerRow slot={sampleSlot} /></div>
        </div>
      </div>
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
  /* Wider than the page's column: each row is as wide as on its own page. 100cqw is this page
     without its scrollbar, so it stands for a Profile or Live page that scrolls. */
  .match-preview {
    width: calc(100cqw - 28px); /* from the column's left padding to the page's edge */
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
  .history {
    width: calc(100cqw - var(--profile-side) - 2 * var(--profile-pad));
  }
  /* The Live page's teams, holding one: a half when the two teams stand side by side. */
  .live {
    width: calc(100cqw - 2 * var(--live-pad));
    margin-left: calc(-1 * var(--team-pad)); /* the row stays in line with its label */
  }
  h4 {
    font-size: 13px;
  }
  .label {
    font-size: 12px;
    color: var(--text-3);
  }
</style>
