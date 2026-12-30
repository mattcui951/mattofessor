<script lang="ts">
  import PlayerRow from './PlayerRow.svelte';
  import { t } from '../lib/i18n.svelte';
  import type { LiveState } from '../lib/types';

  let { live, onprofile }: { live: LiveState; onprofile?: (puuid: string) => void } = $props();

  const many = $derived(live.teams.length > 2);
  function title(i: number, ally: boolean): string {
    if (ally) return t('live.yourTeam');
    if (many) return t('live.team', i + 1);
    return t('live.enemyTeam');
  }
</script>

<div class="teams live-columns" class:many>
  {#each live.teams as team, i (team.id)}
    <!-- A header track, then two tracks per player (the row, its details). Teams side by side
         share the tracks, so the players line up across them whatever each row holds. -->
    <section class="team live-column" style:--tracks={1 + 2 * team.players.length}>
      <header>
        <span class="label" class:ally={team.ally} class:enemy={!team.ally}>{title(i, team.ally)}</span>
      </header>
      {#each team.players as slot, j (slot.puuid || `${team.id}-${j}`)}
        <PlayerRow {slot} {onprofile} />
      {/each}
    </section>
  {/each}
</div>

<style>
  .teams.many {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 36.6667em), 1fr));
  }
  .team {
    display: grid;
    grid-row: span var(--tracks);
    grid-template-rows: subgrid;
    row-gap: 0;
    padding-block: 6px 10px;
  }
  .team :global(.row + .row) {
    margin-top: 2px;
  }
  .team + .team {
    border-left: 1px solid var(--seam);
  }
  @container (max-width: 116.5833em) {
    .teams:not(.many) .team + .team {
      border-left: 0;
      border-top: 1px solid var(--seam);
    }
  }
  header {
    padding: 4px 8px 6px;
    /* Its own size, so the line does not take the 12px the container has for its em limits. */
    font-size: max(var(--mt-min, 0px), calc(13.5px * var(--mt, 1)));
  }
  .label {
    font-family: var(--font-score);
    font-size: max(var(--mt-min, 0px), calc(12px * var(--mt, 1)));
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-3);
  }
  .label.ally {
    color: var(--you);
  }
  .label.enemy {
    color: var(--death);
  }
</style>
