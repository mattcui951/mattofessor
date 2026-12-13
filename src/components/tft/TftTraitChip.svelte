<script lang="ts">
  /** A trait at its breakpoint: the icon and the unit count, coloured by how far its steps go. */
  import TftIcon from './TftIcon.svelte';
  import { traitTone, type TftTrait } from '../../lib/tft';
  import { label } from '../../lib/tft.svelte';
  import { t } from '../../lib/i18n.svelte';

  let { trait, size = 18, count = true }: { trait: TftTrait; size?: number; count?: boolean } = $props();
  const tone = $derived(traitTone(trait.step, trait.steps));
</script>

<span class="tc {tone}" title={t('tft.traitTip', label('trait', trait.id), trait.count, trait.breakpoint)}>
  <TftIcon kind="trait" id={trait.id} {size} title="" />
  {#if count}<b class="num">{trait.count}</b>{/if}
</span>

<style>
  .tc {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 22px;
    padding: 0 6px 0 3px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--tone) 16%, var(--panel-3));
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--tone) 55%, transparent);
    color: var(--tone);
    --tone: var(--text-3);
    flex: none;
  }
  .tc b {
    font-size: 12px;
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
</style>
