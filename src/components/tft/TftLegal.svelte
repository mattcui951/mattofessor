<script lang="ts">
  /** Riot's required line, under every page that shows Riot-derived numbers (a Riot region is picked). */
  import { t } from '../../lib/i18n.svelte';
  import { isRiotRegion } from '../../lib/tft';
  import { currentRegion } from '../../lib/tft.svelte';
</script>

{#if isRiotRegion(currentRegion())}
  <p class="legal">{t('settings.legal')}</p>
{/if}

<style>
  .legal {
    max-width: 96ch;
    margin-top: 18px;
    color: var(--text-3);
    font-size: 11.5px;
    line-height: 1.45;
  }
</style>
