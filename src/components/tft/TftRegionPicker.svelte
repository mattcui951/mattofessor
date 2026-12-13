<script lang="ts">
  /**
   * Which region's numbers the TFT pages show: CN (Tencent), the default, or a Riot region. Riot's
   * regions are offered only when the admin switch or the index's flag allows (see `availableRegions`);
   * otherwise nothing is drawn at all.
   */
  import Select from '../Select.svelte';
  import { t } from '../../lib/i18n.svelte';
  import { currentRegion, regionLabel, regionsOffered, setRegion } from '../../lib/tft.svelte';

  const offered = $derived(regionsOffered());
  const region = $derived(currentRegion());
</script>

{#if offered.length > 1}
  <div class="ctl"><Select label={t('tft.region')} value={region} options={offered.map((r) => ({ value: r, label: regionLabel(r) }))} onchange={setRegion} /></div>
{/if}

<style>
  .ctl {
    flex: none;
    width: 168px;
  }
</style>
