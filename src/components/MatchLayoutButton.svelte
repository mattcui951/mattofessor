<script lang="ts">
  /** The "Aa" button of the match pages' headings, opening the two controls. */
  import MatchLayout from './MatchLayout.svelte';
  import Popover from './Popover.svelte';
  import { t } from '../lib/i18n.svelte';

  let open = $state(false);
  let button = $state<HTMLButtonElement>();

  // Closed by Escape or a click outside: focus comes back (without scrolling the page back up).
  let was = false;
  $effect(() => {
    if (was && !open) setTimeout(() => button?.focus({ preventScroll: true }));
    was = open;
  });

  /** Keep the popover inside the window and the column that would clip it. */
  function inside(node: HTMLElement) {
    const pop = node.parentElement!;
    const box = pop.closest('.main, .view')?.getBoundingClientRect(); // Profile's column, else the page
    const r = pop.getBoundingClientRect();
    const left = Math.max(box?.left ?? 0, 0) + 4;
    const right = Math.min(box?.right ?? innerWidth, innerWidth) - 4;
    const dx = r.left < left ? left - r.left : r.right > right ? right - r.right : 0;
    pop.style.translate = `${dx}px 0`;
  }
</script>

<Popover bind:open width={360}>
  {#snippet anchor(toggle)}
    <button bind:this={button} type="button" class="btn sm" aria-expanded={open} title={t('matchLayout.title')} aria-label={t('matchLayout.title')} onclick={toggle}>Aa</button>
  {/snippet}
  {#snippet children()}
    <div use:inside><MatchLayout /></div>
  {/snippet}
</Popover>
