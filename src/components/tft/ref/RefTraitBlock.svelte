<script lang="ts">
  /** A trait's description and every breakpoint with its text; the one `count` has reached is marked. */
  import RichText from '../../RichText.svelte';
  import TftStyleChip from '../TftStyleChip.svelte';
  import { t } from '../../../lib/i18n.svelte';
  import type { TftTraitStyle } from '../../../lib/tft';
  import { refData } from '../../../lib/tft.svelte';
  import { activeBreakpoint, refTrait } from '../../../lib/tft-ref';
  import RefNote from './RefNote.svelte';

  let { id, count, compact = false, note = false, intro = true }: { id: string; count?: number; compact?: boolean; note?: boolean; intro?: boolean } = $props();
  const tr = $derived(refTrait(refData(), id));
  const active = $derived(activeBreakpoint(tr?.breakpoints, count));
  // A trait with one step (a unique trait) has its text in the description and again in the step: say it once.
  const single = $derived((tr?.breakpoints?.length ?? 0) <= 1 && (tr?.breakpoints?.[0]?.text ?? '') === (tr?.text ?? ''));
</script>

{#if tr}
  <div class="rtb" class:compact>
    {#if intro && tr.text}<RichText text={tr.text} />{/if}
    {#if tr.breakpoints?.length && !(single && intro)}
      <ul>
        {#each tr.breakpoints as b (b.count)}
          <li class:on={active?.count === b.count} class:off={count != null && active?.count !== b.count && b.count > count}>
            <TftStyleChip count={b.count} style={(b.style as TftTraitStyle | null) ?? null} />
            <span class="tx"><RichText text={b.text} /></span>
          </li>
        {/each}
      </ul>
    {/if}
    {#if note}<RefNote kind="trait" texts={[tr.text, ...(tr.breakpoints ?? []).map((b) => b.text)]} />{/if}
  </div>
{/if}

<style>
  .rtb {
    display: grid;
    gap: 8px;
  }
  ul {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 8px;
    align-items: start;
    padding: 4px 6px 4px 4px;
    border-radius: var(--r-md);
  }
  li.on {
    background: color-mix(in oklab, var(--text) 8%, transparent);
    box-shadow: inset 2px 0 0 var(--you);
  }
  li.off {
    opacity: 0.62;
  }
  li :global(.sc) {
    margin-top: 1px;
  }
  .tx {
    min-width: 0;
  }
  .compact li {
    gap: 6px;
  }
</style>
