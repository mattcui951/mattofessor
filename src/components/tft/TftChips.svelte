<script lang="ts" generics="T extends string | number">
  /** A row of filter chips: several can be on (`multi`), or exactly one. Text carries the meaning, colour only helps. */
  let {
    options,
    selected,
    onchange,
    label,
    multi = false,
  }: { options: { value: T; label: string; hint?: string; disabled?: boolean }[]; selected: T[]; onchange: (v: T[]) => void; label: string; multi?: boolean } = $props();

  function click(v: T) {
    if (!multi) return onchange([v]);
    onchange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  }
</script>

<div class="chips" role="group" aria-label={label}>
  {#each options as o (o.value)}
    <button class="chip" class:on={selected.includes(o.value)} aria-pressed={selected.includes(o.value)} disabled={o.disabled} title={o.hint} onclick={() => click(o.value)}>{o.label}</button>
  {/each}
</div>

<style>
  .chips {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .chip {
    height: 28px;
    min-width: 30px;
    padding: 0 10px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    box-shadow: inset 0 0 0 1px var(--seam);
    color: var(--text-2);
    font: 600 12.5px var(--font-ui);
    white-space: nowrap;
    transition: background 120ms, color 120ms, box-shadow 120ms;
  }
  .chip:hover:not(:disabled):not(.on) {
    color: var(--text);
    background: var(--panel-2);
  }
  .chip.on {
    background: color-mix(in oklab, var(--you) 16%, var(--panel-3));
    box-shadow: inset 0 0 0 1px var(--you);
    color: var(--you);
  }
  .chip:disabled {
    opacity: 0.4;
  }
</style>
