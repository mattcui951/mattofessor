<script lang="ts">
  /** The source line under full reference texts, and a mark when a text is still the Chinese original. */
  import { t } from '../../../lib/i18n.svelte';
  import { tftRef } from '../../../lib/tft.svelte';
  import { entryUntranslated, refSource, type RefKind } from '../../../lib/tft-ref';

  let { kind, texts = [] }: { kind: RefKind; texts?: (string | undefined)[] } = $props();
  const lang = $derived(tftRef.lang);
  const untranslated = $derived(entryUntranslated(texts, lang));
</script>

<p class="rn">
  {#if untranslated}<b class="warn">{t('tft.ref.untranslated')}</b>{/if}
  <span>{t(`tft.ref.source.${refSource(lang, kind)}`)}</span>
</p>

<style>
  .rn {
    margin: 0;
    color: var(--text-3);
    font-size: 11px;
    line-height: 1.4;
  }
  .warn {
    display: block;
    color: var(--warn);
    font-weight: 600;
  }
</style>
