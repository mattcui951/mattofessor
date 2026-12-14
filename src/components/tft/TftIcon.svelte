<script lang="ts">
  /** A TFT unit, trait, item or augment icon (Data Dragon); an unknown id shows as text, never breaks. */
  import Img from '../Img.svelte';
  import { tip as hoverTip } from '../../lib/hover.svelte';
  import { iconOf, label, names } from '../../lib/tft.svelte';
  import { hasTip, refTip } from '../../lib/tft-tip.svelte';

  /** `tip`: the hover card from the reference file (on by default; off where a parent draws it). A given `title` shows as the card's note. */
  let { kind, id, size = 24, round = false, title, tip = true }: { kind: 'unit' | 'trait' | 'item' | 'augment'; id: string; size?: number; round?: boolean; title?: string; tip?: boolean } = $props();
  const src = $derived(iconOf(kind, id));
  const plate = $derived(kind === 'trait' || kind === 'augment');
  const card = $derived(tip && hasTip(kind, id));
</script>

<span class="ti" style="width:var(--game-icon-size,{size}px);height:var(--game-icon-size,{size}px)" title={card ? undefined : (title ?? label(kind, id))} use:hoverTip={() => (tip ? refTip(kind, id, { note: title && title !== label(kind, id) ? title : undefined }) : null)}>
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
