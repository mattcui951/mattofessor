<script lang="ts">
  /** TFT comp lists: your own tier lists of the current patch's comps, kept in this app. */
  import '../components/tft/tft.css';
  import CompLists from '../components/tft/CompLists.svelte';
  import TftToolFrame from '../components/tft/TftToolFrame.svelte';
  import { t } from '../lib/i18n.svelte';
  import { savedPick, savePick } from '../lib/tft.svelte';
  import { tftPage } from '../lib/tft-page.svelte';

  let { list }: { list?: string } = $props();
  let chosen = $state<string | undefined>();
  // Comps come from the "all ranks" file: a list is about the patch, not a bracket.
  const page = tftPage('tftLists', () => ({ patch: chosen, tier: 'all' }), { tier: true });
  const cs = $derived(page.tierData);
  function pickPatch(p: string) {
    chosen = p;
    savePick({ ...savedPick(), patch: p });
  }
  // An empty or missing bracket file still lets lists be made and shared; only the picker pool is short.
  const status = $derived(cs?.status === 'ok' && cs.data ? 'ok' : cs?.status === 'missing' ? 'ok' : (cs?.status ?? 'loading'));
</script>

<TftToolFrame {page} title={t('tft.listsTitle')} note={t('tft.listsNote')} {status} error={cs?.error} {pickPatch}>
  {#key page.patch}<CompLists comps={cs?.data?.comps ?? []} patch={page.patch} tier="all" pickId={list} />{/key}
</TftToolFrame>
