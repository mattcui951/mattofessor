<script lang="ts">
  /** Text size and density of the match history and live match pages; applies and saves at once. */
  import { t } from '../lib/i18n.svelte';
  import { MATCH_DENSITIES, MATCH_TEXTS, matchDensity, matchText } from '../lib/matchLayout';
  import { app, updateSettings } from '../lib/state.svelte';
</script>

{#snippet group<T extends string>(label: string, all: T[], value: T, pick: (v: T) => void)}
  <div class="group">
    <span class="name">{label}</span>
    <div class="view" role="group" aria-label={label}>
      {#each all as v (v)}
        <button type="button" aria-pressed={v === value} class:on={v === value} onclick={() => pick(v)}>{t(`matchLayout.${v}`)}</button>
      {/each}
    </div>
  </div>
{/snippet}

<div class="layout">
  {@render group(t('matchLayout.text'), MATCH_TEXTS, matchText(app.settings?.matchText), (v) => updateSettings({ matchText: v }))}
  {@render group(t('matchLayout.density'), MATCH_DENSITIES, matchDensity(app.settings?.matchDensity), (v) => updateSettings({ matchDensity: v }))}
</div>

<style>
  .layout {
    display: grid;
    gap: 10px;
  }
  .group {
    display: grid;
    justify-items: start;
    gap: 4px;
  }
  .name {
    font-size: 12.5px;
    color: var(--text-2);
  }
  .view {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    background: var(--panel);
    border: 1px solid var(--seam);
    border-radius: var(--r-md);
    padding: 2px;
  }
  button {
    height: 24px;
    padding: 0 10px;
    border-radius: var(--r-sm);
    color: var(--text-2);
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }
  button.on {
    background: var(--panel-3);
    color: var(--you);
  }
</style>
