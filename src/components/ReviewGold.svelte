<script lang="ts">
  import { clock, leadChange, type Review } from '../lib/review';
  import { num } from '../lib/format';
  import { t } from '../lib/i18n.svelte';
  import { champName } from '../lib/dd.svelte';

  let { review, selected, compare }: { review: Review; selected?: number; compare: (id: number) => void } = $props();
  let personal = $state(false);
  let cursor = $state<number | null>(null);
  const points = $derived(review.samples.map((s) => ({
    time: s.timestamp, value: personal && s.vsOpponent !== null ? s.vsOpponent : s.team,
  })));
  const first = $derived(points[0].time);
  const last = $derived(points.at(-1)!.time);
  const end = $derived(review.end);
  const high = $derived(Math.max(100, ...points.map((p) => p.value)));
  const low = $derived(Math.min(-100, ...points.map((p) => p.value)));
  const x = (time: number) => time / end * 600;
  const y = (value: number) => 8 + (high - value) / (high - low) * 102;
  const path = $derived(points.map((p) => x(p.time) + ',' + y(p.value)).join(' '));
  const closest = (time: number) => points.reduce((a, b) => Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a);
  const active = $derived(closest(cursor ?? selected ?? end));
  const change = $derived(leadChange(points));
  const signed = (v: number) => (v > 0 ? '+' : '') + num(v);
  type Input = { currentTarget: HTMLInputElement };
  function point(e: PointerEvent & Input) {
    cursor = first + (e.offsetX / e.currentTarget.clientWidth) * (last - first);
  }
  // The range counts samples, which are not evenly spaced (the last one is at the end of the game):
  // it serves the keyboard, and a press keeps the minute under the pointer.
  let pressed = false;
  function step(e: Event & Input) {
    if (pressed) e.currentTarget.valueAsNumber = points.indexOf(active);
    else cursor = points[e.currentTarget.valueAsNumber].time;
  }
  function pick(id: number) {
    personal = Boolean(id);
    if (id) compare(id);
  }
</script>

<div class="chart">
  <div class="tools">
    <h3>{t('review.gold')}</h3>
    <select aria-label={t('review.gold')} value={personal ? review.rival?.participantId : 0}
      onchange={(e) => pick(Number(e.currentTarget.value))}>
      <option value={0}>{t('review.team')}</option>
      {#each review.enemies as p (p.participantId)}
        <option value={p.participantId}>{t('review.versus', champName(review.me.championId), champName(p.championId))}</option>
      {/each}
    </select>
  </div>
  <div class="value num">
    {clock(active.time)}
    <strong class:behind={active.value < 0}>{signed(active.value)} G</strong>
  </div>
  <div class="plot">
    <svg viewBox="0 0 600 118" preserveAspectRatio="none" aria-hidden="true">
      {#each [8, 59, 110] as row}
        <line x1="0" x2="600" y1={row} y2={row} stroke="var(--seam)" />
      {/each}
      <line x1="0" x2="600" y1={y(0)} y2={y(0)} stroke="var(--text-3)" stroke-dasharray="4 4" />
      <polygon points="{x(first)},{y(0)} {path} {x(last)},{y(0)}" fill="var(--objective)" opacity=".10" />
      <polyline points={path} fill="none" stroke="var(--objective)" stroke-width="2" vector-effect="non-scaling-stroke" />
      {#each review.deaths as d}
        <line x1={x(d.timestamp)} x2={x(d.timestamp)} y1="0" y2="118" stroke="var(--death)" stroke-dasharray="2 4" opacity=".6" />
      {/each}
      <line x1={x(active.time)} x2={x(active.time)} y1="0" y2="118" stroke="var(--you)" />
    </svg>
    <i style:left={(x(active.time) / 6) + '%'} style:top={(y(active.value) / 1.18) + '%'}></i>
    <input type="range" min="0" style:left={(x(first) / 6) + '%'} style:width={((x(last) - x(first)) / 6) + '%'} max={points.length - 1} step="1" aria-label={t('review.gold')}
      aria-valuetext={clock(active.time) + ' ' + signed(active.value)} value={points.indexOf(active)}
      oninput={step}
      onpointermove={point}
      onpointerdown={(e) => { pressed = true; point(e); }}
      onpointerup={() => pressed = false}
      onpointercancel={() => pressed = false}
      onblur={() => cursor = null}
      onpointerleave={(e) => { if (e.currentTarget !== document.activeElement) cursor = null; }} />
  </div>
  <div class="axis num">
    <span>{clock(0)}</span>
    <span>{clock(end / 2)}</span>
    <span>{clock(end)}</span>
  </div>
  {#if change}
    <div class="turn">
      {t('review.swing')}
      <span class="num">{clock(change.from.time)} <b class:behind={change.from.value < 0}>{signed(change.from.value)} G</b></span>
      →
      <span class="num">{clock(change.to.time)} <b class:behind={change.to.value < 0}>{signed(change.to.value)} G</b></span>
    </div>
  {/if}
</div>

<style>
  .chart { display: grid; gap: 6px; min-width: 0; }
  .tools, .value, .axis { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .tools, .axis { justify-content: space-between; }
  .tools { color: var(--text); }
  select { max-width: 100%; background: var(--panel-2); border: 1px solid var(--seam); padding: 4px 7px; border-radius: var(--r-sm); }
  strong { font-size: calc(17px * var(--mt, 1)); color: var(--win); }
  .turn { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  b { color: var(--win); }
  .behind { color: var(--death); }
  .plot { height: 118px; position: relative; margin: 0 4px; }
  svg { width: 100%; height: 100%; }
  i { position: absolute; width: 9px; height: 9px; background: var(--you); border-radius: 50%; transform: translate(-50%, -50%); }
  input { position: absolute; top: 0; height: 100%; opacity: 0; cursor: crosshair; margin: 0; }
  .plot:has(:focus-visible) { outline: 1px solid var(--you); }
  .axis { font-size: max(var(--mt-min, 0px), calc(11px * var(--mt, 1))); color: var(--text-3); }
</style>
