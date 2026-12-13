<script lang="ts">
  /** A TFT unit, trait, item or augment icon (Data Dragon); an unknown id shows as text, never breaks. */
  import Img from '../Img.svelte';
  import { iconOf, label, names } from '../../lib/tft.svelte';

  let { kind, id, size = 24, round = false, title }: { kind: 'unit' | 'trait' | 'item' | 'augment'; id: string; size?: number; round?: boolean; title?: string } = $props();
  const src = $derived(iconOf(kind, id));
  const plate = $derived(kind === 'trait' || kind === 'augment');
</script>

<span class="ti" style="width:{size}px;height:{size}px" title={title ?? label(kind, id)}>
  <Img {src} {size} {round} {plate} alt={label(kind, id)} />
  {#if !src && names.key}<span class="fb">{id.replace(/^DA_/, '')}</span>{/if}
</span>

<style>
  .ti {
    position: relative;
    display: inline-block;
    flex: none;
    vertical-align: middle;
  }
  .fb {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 1px;
    overflow: hidden;
    font: 600 8px/1.05 var(--font-ui);
    color: var(--text-3);
    text-align: center;
    word-break: break-all;
  }
</style>
