<script lang="ts">
  /**
   * One line over a few labelled steps (the champion's win rate patch by patch). With `fmt` it
   * is a general series (TFT: average place or play rate per day): its own number format, a
   * padded axis with round ticks, `invert` for a value where lower is better (the best at the
   * top), labels thinned to what fits, and `marks` (a dashed line and a label where a patch begins).
   */
  import { tip, type HoverInfo } from '../lib/hover.svelte';
  import { pct1 } from '../lib/meta.svelte';

  let {
    points,
    current,
    fmt,
    invert = false,
    height = 150,
    marks = [],
    name = '',
  }: {
    points: { label: string; value: number; hover: HoverInfo }[];
    current?: string;
    fmt?: (v: number) => string;
    invert?: boolean;
    height?: number;
    /** Before the point at `index`: a dashed line with `label` at the top. */
    marks?: { index: number; label: string }[];
    name?: string;
  } = $props();

  let width = $state(320);
  const H = $derived(height);
  const PAD = { l: 40, r: 18, t: 22, b: 24 };
  const generic = $derived(Boolean(fmt));
  const axis = (v: number) => (fmt ? fmt(v) : `${Math.round(v * 100)}%`);
  const show = (v: number) => (fmt ? fmt(v) : `${pct1(v)}%`);
  const padL = $derived(generic ? 46 : PAD.l);

  /** A tick step of 1, 2 or 5 times a power of ten, giving about three to five lines. */
  function niceStep(range: number): number {
    const raw = range / 3.5;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const m = raw / p;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  }

  const scale = $derived.by(() => {
    const vals = points.map((p) => p.value);
    let lo: number;
    let hi: number;
    let ticks: number[] = [];
    if (generic) {
      const mn = Math.min(...vals);
      const mx = Math.max(...vals);
      const pad = (mx - mn) * 0.2 || Math.abs(mx) * 0.05 || 0.1;
      lo = mn - pad;
      hi = mx + pad;
      const step = niceStep(hi - lo);
      for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(Math.round(v / step) * step);
    } else {
      lo = Math.floor((Math.min(...vals) - 0.005) * 100) / 100;
      hi = Math.ceil((Math.max(...vals) + 0.005) * 100) / 100;
      const step = hi - lo > 0.06 ? 0.02 : 0.01;
      for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 1000) / 1000);
    }
    const y = (v: number) => {
      const f = (v - lo) / (hi - lo || 1);
      return PAD.t + (invert ? f : 1 - f) * (H - PAD.t - PAD.b);
    };
    return { y, ticks };
  });
  const x = (i: number) => padL + (points.length < 2 ? (width - padL - PAD.r) / 2 : (i / (points.length - 1)) * (width - padL - PAD.r));
  const path = $derived(points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${scale.y(p.value)}`).join(' '));
  let active = $state<number | null>(null);

  // Labels that fit: about one per 58 px, always the first and the last.
  const every = $derived(generic ? Math.max(1, Math.ceil(points.length / Math.max(1, Math.floor((width - padL - PAD.r) / 58)))) : 1);
  const showLabel = (i: number) => !generic || i === points.length - 1 || (i % every === 0 && points.length - 1 - i >= every / 2);
  const dense = $derived(points.length > 18);
</script>

<div class="chart" bind:clientWidth={width}>
  <svg viewBox="0 0 {width} {H}" width={width} height={H} role="img" aria-label="{name ? name + ': ' : ''}{points.map((p) => `${p.label} ${show(p.value)}`).join(', ')}">
    {#each scale.ticks as v (v)}
      <line class="grid" x1={padL} x2={width - PAD.r} y1={scale.y(v)} y2={scale.y(v)} />
      <text class="axis" x={padL - 6} y={scale.y(v) + 3.5} text-anchor="end">{axis(v)}</text>
    {/each}
    {#each marks as m (m.index)}
      {@const mx = (x(m.index) + x(m.index - 1)) / 2}
      <line class="mark" x1={mx} x2={mx} y1={PAD.t - 8} y2={H - PAD.b} />
      <text class="mark-l" x={mx + 4} y={PAD.t - 10}>{m.label}</text>
    {/each}
    {#if active !== null}<line class="cross" x1={x(active)} x2={x(active)} y1={PAD.t - 8} y2={H - PAD.b} />{/if}
    <path class="line" d={path} />
    {#each points as p, i (i)}
      {@const px = x(i)}
      {@const py = scale.y(p.value)}
      <g
        class="pt"
        class:now={p.label === current}
        use:tip={() => p.hover}
        role="listitem"
        aria-label="{p.label} {show(p.value)}"
        onmouseenter={() => (active = i)}
        onmouseleave={() => (active = null)}
        onfocus={() => (active = i)}
        onblur={() => (active = null)}
      >
        <rect class="hit" x={px - (dense ? 8 : 24)} y={PAD.t - 16} width={dense ? 16 : 48} height={H - PAD.t - PAD.b + 16} />
        <circle cx={px} cy={py} r={p.label === current ? 5 : dense ? 2.5 : 4} />
        {#if i === points.length - 1 || p.label === current || active === i}<text class="val" x={Math.min(px, width - 22)} y={py - 10} text-anchor="middle">{show(p.value)}</text>{/if}
        {#if showLabel(i)}<text class="axis lab" x={px} y={H - 7} text-anchor="middle">{p.label}</text>{/if}
      </g>
    {/each}
  </svg>
</div>

<style>
  .chart {
    width: 100%;
    min-width: 0;
  }
  svg {
    display: block;
    overflow: visible;
  }
  .grid {
    stroke: var(--seam);
  }
  .cross {
    stroke: var(--seam-strong);
  }
  .mark {
    stroke: var(--text-3);
    stroke-dasharray: 3 3;
    opacity: 0.7;
  }
  .mark-l {
    fill: var(--text-3);
    font: 600 10.5px var(--font-ui);
  }
  .axis {
    fill: var(--text-3);
    font-size: 10.5px;
  }
  .lab {
    font-size: 11.5px;
    fill: var(--text-2);
  }
  .line {
    fill: none;
    stroke: var(--you);
    stroke-width: 2;
    stroke-linejoin: round;
  }
  .hit {
    fill: transparent;
  }
  .pt {
    outline: none;
  }
  circle {
    fill: var(--you);
    stroke: var(--panel);
    stroke-width: 2;
  }
  .pt.now .lab {
    fill: var(--text);
    font-weight: 700;
  }
  .val {
    fill: var(--text);
    font: 600 11.5px var(--font-ui);
  }
</style>
