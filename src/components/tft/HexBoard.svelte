<script lang="ts" module>
  export type HexCell = { row: number; col: number; heat?: number; top?: string; sub?: string; unit?: string; title: string; star?: number; items?: string[] };
</script>

<script lang="ts">
  /**
   * TFT's 4 x 7 hex board, front row (1) on top, back row (4) at the bottom, even rows shifted
   * half a hex as in the game. Cells are heat-coloured (`heat` 0..1) with two text lines, or hold a unit.
   * With `interactive` (the Team Builder) every hex is a button: click or Enter picks it, a unit
   * drags to another hex (swap) or out of the board (remove), right-click or Delete removes it, and
   * `onitem` takes an item dropped on a unit.
   */
  import TftIcon from './TftIcon.svelte';
  import TftUnit from './TftUnit.svelte';
  import { t } from '../../lib/i18n.svelte';

  type Hex = { row: number; col: number };
  let {
    cells,
    w = 58,
    interactive = false,
    selected = null,
    onpick,
    onremove,
    ondragunit,
    ondrop,
    ondragend,
  }: {
    cells: HexCell[];
    w?: number;
    interactive?: boolean;
    selected?: Hex | null;
    onpick?: (h: Hex) => void;
    onremove?: (h: Hex) => void;
    /** A unit on the board starts to drag. */
    ondragunit?: (h: Hex) => void;
    /** Something was dropped on a hex (what is up to the page, which knows what it is dragging). */
    ondrop?: (h: Hex) => void;
    /** A drag ended; `outside` when it was not dropped on any hex. */
    ondragend?: (outside: boolean) => void;
  } = $props();
  const W = $derived(w);
  const H = $derived(Math.round((W * 2) / Math.sqrt(3)));
  const STEP = $derived(Math.round(H * 0.75));
  const at = (r: number, c: number) => cells.find((x) => x.row === r && x.col === c);
  let over = $state<string | null>(null);
  let dropped = false;
</script>

<div class="board" class:interactive role={interactive ? 'group' : 'img'} aria-label="TFT board" style="width:{W * 7.5}px;height:{STEP * 3 + H}px;--w:{W}px;--h:{H}px">
  {#each [1, 2, 3, 4] as r (r)}
    {#each [1, 2, 3, 4, 5, 6, 7] as c (c)}
      {@const x = at(r, c)}
      {@const pos = `left:${(c - 1) * W + (r % 2 === 0 ? W / 2 : 0)}px;top:${(r - 1) * STEP}px;--heat:${Math.round((x?.heat ?? 0) * 78)}%`}
      {#if interactive}
        <button
          class="hex"
          class:on={x !== undefined}
          class:sel={selected?.row === r && selected?.col === c}
          class:over={over === `${r}-${c}`}
          style={pos}
          title={x?.title ?? t('tft.hexEmpty', r, c)}
          aria-label={x ? x.title : t('tft.hexEmpty', r, c)}
          aria-pressed={selected?.row === r && selected?.col === c}
          draggable={x?.unit ? 'true' : 'false'}
          onclick={() => onpick?.({ row: r, col: c })}
          oncontextmenu={(e) => {
            e.preventDefault();
            if (x?.unit) onremove?.({ row: r, col: c });
          }}
          onkeydown={(e) => {
            if ((e.key === 'Delete' || e.key === 'Backspace') && x?.unit) {
              e.preventDefault();
              onremove?.({ row: r, col: c });
            }
          }}
          ondragstart={(e) => {
            if (!x?.unit) return e.preventDefault();
            dropped = false;
            e.dataTransfer?.setData('text/plain', x.unit);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
            ondragunit?.({ row: r, col: c });
          }}
          ondragover={(e) => {
            e.preventDefault();
            over = `${r}-${c}`;
          }}
          ondragleave={() => (over = null)}
          ondrop={(e) => {
            e.preventDefault();
            over = null;
            dropped = true;
            ondrop?.({ row: r, col: c });
          }}
          ondragend={() => {
            over = null;
            ondragend?.(!dropped);
          }}
        >
          {#if x?.unit}
            <span class="stars" aria-hidden="true">{(x.star ?? 1) > 1 ? '★'.repeat(x.star ?? 1) : ''}</span>
            <TftUnit id={x.unit} size={Math.round(W * 0.6)} title="" bare />
            <span class="its">{#each x.items ?? [] as it, i (i)}<TftIcon kind="item" id={it} size={Math.max(11, Math.round(W * 0.17))} title="" />{/each}</span>
          {/if}
        </button>
      {:else}
        <span class="hex" class:on={x !== undefined} style={pos} title={x?.title ?? ''}>
          {#if x?.unit}
            <TftUnit id={x.unit} size={36} title="" bare />
          {:else if x}
            <b class="num">{x.top}</b>
            <small class="num">{x.sub}</small>
          {/if}
        </span>
      {/if}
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
  /* The builder's hexes: buttons. A clipped hex cannot show an outline, so focus, the picked hex and a drop
     target all thicken and recolour the rim. */
  .interactive .hex {
    padding: 0;
    cursor: pointer;
    grid-template-rows: auto auto auto;
    align-content: center;
    row-gap: 1px;
    transition: background 100ms;
  }
  .interactive .hex::before {
    inset: 3px;
  }
  .interactive .hex.on::before {
    background: var(--panel-3);
  }
  .interactive .hex:hover {
    background: var(--seam-strong);
  }
  .interactive .hex:focus-visible,
  .interactive .hex.sel {
    background: var(--you);
  }
  .interactive .hex:focus-visible::before,
  .interactive .hex.sel::before {
    inset: 4px;
  }
  .interactive .hex.over {
    background: var(--win);
  }
  .stars {
    height: 9px;
    font-size: 8px;
    line-height: 9px;
    letter-spacing: -1px;
    color: var(--rar-gold);
    white-space: nowrap;
  }
  .its {
    display: flex;
    justify-content: center;
    gap: 0;
    height: 12px;
  }
</style>
