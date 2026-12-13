<script lang="ts" module>
  export type HexCell = { row: number; col: number; heat?: number; top?: string; sub?: string; unit?: string; title: string };
</script>

<script lang="ts">
  /**
   * TFT's 4 x 7 hex board, front row (1) on top, back row (4) at the bottom, even rows shifted
   * half a hex as in the game. Cells are heat-coloured (`heat` 0..1) with two text lines, or hold a unit.
   */
  import TftUnit from './TftUnit.svelte';

  let { cells }: { cells: HexCell[] } = $props();
  const W = 58;
  const H = Math.round((W * 2) / Math.sqrt(3));
  const STEP = Math.round(H * 0.75);
  const at = (r: number, c: number) => cells.find((x) => x.row === r && x.col === c);
</script>

<div class="board" role="img" aria-label="TFT board" style="width:{W * 7.5}px;height:{STEP * 3 + H}px;--w:{W}px;--h:{H}px">
  {#each [1, 2, 3, 4] as r (r)}
    {#each [1, 2, 3, 4, 5, 6, 7] as c (c)}
      {@const x = at(r, c)}
      <span
        class="hex"
        class:on={x !== undefined}
        style="left:{(c - 1) * W + (r % 2 === 0 ? W / 2 : 0)}px;top:{(r - 1) * STEP}px;--heat:{Math.round((x?.heat ?? 0) * 78)}%"
        title={x?.title ?? ''}
      >
        {#if x?.unit}
          <TftUnit id={x.unit} size={36} title="" bare />
        {:else if x}
          <b class="num">{x.top}</b>
          <small class="num">{x.sub}</small>
        {/if}
      </span>
    {/each}
  {/each}
</div>

<style>
  .board {
    position: relative;
    flex: none;
  }
  .hex {
    position: absolute;
    width: var(--w);
    height: var(--h);
    display: grid;
    place-content: center;
    justify-items: center;
    line-height: 1.1;
    background: var(--seam);
    clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
  }
  /* A slightly smaller inner hex shows as a rim; cells with no data stay a dim outline. */
  .hex::before {
    content: '';
    position: absolute;
    inset: 2px;
    background: var(--bg-sunk);
    clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
  }
  .hex.on::before {
    background: color-mix(in oklab, var(--you) var(--heat), var(--panel-3));
  }
  .hex > * {
    position: relative;
  }
  b {
    font-size: 12.5px;
    color: var(--text);
  }
  small {
    font-size: 10px;
    color: var(--text-2);
  }
</style>
