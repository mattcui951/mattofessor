<script lang="ts">
  /** A trait breakpoint (the unit count) in the colour of its style; the style's name is in the text for screen readers and the hover. */
  import { t } from '../../lib/i18n.svelte';
  import type { TftTraitStyle } from '../../lib/tft';

  let { count, style }: { count: number; style: TftTraitStyle | null } = $props();
</script>

<span class="sc {style ?? 'none'}" title={style ? t(`tft.style.${style}`) : ''}>
  <b class="num">{count}</b>
  {#if style}<span class="sr">{t(`tft.style.${style}`)}</span>{/if}
</span>

<style>
  .sc {
    --tone: var(--text-3);
    display: inline-grid;
    place-items: center;
    min-width: 28px;
    height: 22px;
    padding: 0 7px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--tone) 16%, var(--panel-3));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--tone) 55%, transparent);
    color: var(--tone);
  }
  .sc b {
    font-size: 12.5px;
  }
  .bronze {
    --tone: #cf8f5c;
  }
  .silver {
    --tone: var(--rar-silver);
  }
  .gold {
    --tone: var(--rar-gold);
  }
  .prismatic {
    --tone: var(--rar-prismatic);
  }
  .unique {
    --tone: var(--text-2);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
