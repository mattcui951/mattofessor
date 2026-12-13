<script lang="ts">
  /** TFT Team Builder: build a board on the 4 x 7 hexes, see its traits, save it, share it as a code. */
  import '../components/tft/tft.css';
  import TeamBuilder from '../components/tft/TeamBuilder.svelte';
  import TftToolFrame from '../components/tft/TftToolFrame.svelte';
  import { t } from '../lib/i18n.svelte';
  import { savedPick, savePick } from '../lib/tft.svelte';
  import { tftPage } from '../lib/tft-page.svelte';

  let { code }: { code?: string } = $props();
  let chosen = $state<string | undefined>();
  const page = tftPage('tftBuilder', () => ({ patch: chosen }), { set: true });
  const set = $derived(page.set);
  function pickPatch(p: string) {
    chosen = p;
    savePick({ ...savedPick(), patch: p });
  }
</script>

<TftToolFrame {page} title={t('tft.builderTitle')} note={t('tft.builderNote')} status={set?.status === 'ok' && set.data ? 'ok' : (set?.status ?? 'loading')} error={set?.error} {pickPatch}>
  {#if set?.data}
    {#key page.patch}<TeamBuilder set={set.data} {code} />{/key}
  {/if}
</TftToolFrame>
