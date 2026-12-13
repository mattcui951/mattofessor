<script lang="ts">
  /**
   * The Guide tab: our own opinion (a dashed box, no statistics inside) of how to play a comp:
   * difficulty, the stage-round plan as a timeline, early boards, tips. Without a written guide
   * it shows the standard levelling for this kind of comp, marked as not measured. In the
   * admin's copy an Edit button opens the editor.
   */
  import GuideEditor from './GuideEditor.svelte';
  import TftUnit from './TftUnit.svelte';
  import Icon from '../Icon.svelte';
  import { adminMode, content, editContent } from '../../lib/content.svelte';
  import { t, i18n } from '../../lib/i18n.svelte';
  import { locale } from '../../lib/locales';
  import { levelPlan, type TftComp, type TftTierData } from '../../lib/tft';
  import { costOf, label, nameOf } from '../../lib/tft.svelte';
  import { compName } from '../../lib/tft';
  import { boardFromEarly, guideIsOld, movableGuide, pickedLang, pickList, pickText, sortPlan, starFromComp, TEMPLATES, templateKind, type TemplateStep } from '../../lib/tft-guide';
  import { go, errorText, toast } from '../../lib/state.svelte';
  import { encodeBoard } from '../../lib/tft-tools';
  import type { TftPlanAction } from '../../lib/types';

  let { comp, data, patch }: { comp: TftComp; data: TftTierData; patch: string } = $props();

  const guide = $derived(content.data.tftGuides?.[comp.id]);
  const admin = $derived(adminMode());
  const lang = $derived(i18n.lang);
  let editing = $state(false);
  // Another comp's open editor does not carry over.
  $effect(() => {
    comp.id;
    editing = false;
  });

  const kind = $derived(templateKind(levelPlan(comp, costOf)));
  type Step = { stage: string; action: TftPlanAction; level?: number | null; note: string };
  const steps = $derived.by((): Step[] => {
    if (guide) return sortPlan(guide.plan).map((s) => ({ stage: s.stage, action: s.action, level: s.level, note: pickText(s.note, lang) }));
    return kind ? TEMPLATES[kind].map((s: TemplateStep) => ({ stage: s.stage, action: s.action, level: s.level, note: s.note ? t(s.note) : '' })) : [];
  });
  const custom = $derived(pickText(guide?.name, lang));
  const generated = $derived(compName(comp, nameOf));
  const tips = $derived(pickList(guide?.tips, lang));
  const old = $derived(guide ? guideIsOld(guide, data.patch || patch) : false);
  const moveFrom = $derived(admin ? movableGuide(content.data.tftGuides, comp.id, data.comps.map((c) => c.id)) : null);
  const ICON: Record<TftPlanAction, 'trend' | 'refresh' | 'timer' | 'lock' | 'nodes'> = { level: 'trend', roll: 'refresh', slowroll: 'timer', hold: 'lock', pivot: 'nodes' };
  const langNote = (map: Record<string, string | string[]> | undefined) => {
    const l = pickedLang(map, lang);
    return l && l !== lang ? t('tft.g.shownIn', locale(l).name) : '';
  };
  const tipsNote = $derived(langNote(guide?.tips));
  const nameNote = $derived(langNote(guide?.name));

  const early = $derived(sortPlan(guide?.early ?? []));
  const open = (b: (typeof early)[number]) => go({ name: 'tftBuilder', code: encodeBoard(boardFromEarly(b, data.set, starFromComp(comp))) });

  async function move() {
    if (!moveFrom) return;
    try {
      await editContent({ kind: 'renameTftGuide', from: moveFrom, to: comp.id });
      toast(t('tft.g.moved'), 'good');
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
</script>

{#if editing}
  <GuideEditor {comp} {data} {patch} {guide} {kind} onclose={() => (editing = false)} />
{:else}
  <section class="guide" class:std={!guide} aria-label={t('tft.g.label')}>
    <header class="gh">
      <span class="stamp"><Icon name="book" size={13} />{t('tft.g.label')}</span>
      <span class="who">
        {#if guide}
          {t('tft.g.byUs', guide.patch || patch)}
        {:else}
          {t('tft.g.std')}{#if kind}<b class="kind">{t(`tft.g.kind.${kind}`)}</b>{/if}
        {/if}
      </span>
      {#if guide?.difficulty}<span class="diff {guide.difficulty}" title={t('tft.g.diffTip', t(`tft.g.diff.${guide.difficulty}`))}>{t(`tft.g.diff.${guide.difficulty}`)}</span>{/if}
      {#if admin}
        <button class="btn sm" onclick={() => (editing = true)}><Icon name="edit" size={14} />{guide ? t('tft.g.edit') : t('tft.g.write')}</button>
      {/if}
    </header>

    {#if old}<p class="warn"><Icon name="warn" size={14} />{t('tft.g.old', guide?.patch ?? '', data.patch || patch)}</p>{/if}
    {#if moveFrom}
      <p class="warn move"><Icon name="link" size={14} /><span>{t('tft.g.moveHint')}</span><button class="btn sm" onclick={move}>{t('tft.g.move')}</button></p>
    {/if}
    {#if custom}<p class="cname"><b>{custom}</b><small>{nameNote ? `${generated} - ${nameNote}` : generated}</small></p>{/if}

    <div class="sect">
      <h4 class="gt">{t('tft.g.plan')}</h4>
      {#if steps.length}
        <ol class="line">
          {#each steps as s, i (i)}
            <li class="step {s.action}">
              <span class="st">{s.stage}</span>
              <b class="act"><Icon name={ICON[s.action]} size={14} />{t(`tft.g.act.${s.action}`)}{#if s.action === 'level' && s.level}<span class="lv">{t('tft.g.levelN', s.level)}</span>{/if}</b>
              {#if s.note}<span class="nt">{s.note}</span>{/if}
            </li>
          {/each}
        </ol>
      {:else}
        <p class="dim">{t('tft.g.noPlan')}</p>
      {/if}
    </div>

    {#if early.length}
      <div class="sect">
        <h4 class="gt">{t('tft.g.early')}<small>{t('tft.g.earlyNote')}</small></h4>
        <div class="eb">
          {#each early as b, i (i)}
            <div class="board">
              <span class="st">{b.stage}</span>
              <span class="us">{#each b.units as u (u)}<TftUnit id={u} size={32} items={b.items[u] ?? []} title={label('unit', u)} />{/each}</span>
              <button class="btn sm ghost" title={t('tft.openBuilderTip')} onclick={() => open(b)}><Icon name="hexes" size={14} />{t('tft.openBuilder')}</button>
            </div>
          {/each}
        </div>
      </div>
    {/if}

    {#if tips.length}
      <div class="sect">
        <h4 class="gt">{t('tft.g.tips')}{#if tipsNote}<small>{tipsNote}</small>{/if}</h4>
        <ul class="tips">{#each tips as tip, i (i)}<li>{tip}</li>{/each}</ul>
      </div>
    {/if}

    {#if !guide}<p class="dim foot">{t('tft.g.none')} {t('tft.g.noneAdmin')}</p>{/if}
  </section>
{/if}

<style>
  .guide {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    padding: 12px 14px 14px;
    border: 1.5px dashed color-mix(in oklab, var(--objective) 55%, var(--seam-strong));
    border-radius: var(--r-lg);
    background: color-mix(in oklab, var(--objective) 4%, var(--bg-sunk));
  }
  .guide.std {
    border-color: var(--seam-strong);
    background: var(--bg-sunk);
  }
  .gh {
    display: flex;
    align-items: center;
    gap: 8px 10px;
    flex-wrap: wrap;
  }
  .stamp {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 20px;
    padding: 0 8px;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--objective) 18%, transparent);
    color: var(--objective);
    font: 700 11px var(--font-score);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .std .stamp {
    background: var(--panel-3);
    color: var(--text-3);
  }
  .who {
    flex: 1 1 220px;
    min-width: 0;
    color: var(--text-2);
    font-size: 12.5px;
    line-height: 1.4;
  }
  .kind {
    margin-left: 6px;
    color: var(--text);
  }
  .diff {
    height: 20px;
    padding: 0 8px;
    display: inline-flex;
    align-items: center;
    border-radius: var(--r-sm);
    font: 700 11px var(--font-score);
    background: var(--panel-3);
  }
  .diff.easy {
    color: var(--win);
  }
  .diff.medium {
    color: var(--objective);
  }
  .diff.hard {
    color: var(--death);
  }
  .warn {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin: 0;
    padding: 6px 10px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--warn) 14%, transparent);
    color: var(--warn);
    font-size: 12.5px;
  }
  .warn.move span {
    flex: 1 1 200px;
    color: var(--text-2);
  }
  .cname {
    display: grid;
    gap: 1px;
    margin: 0;
  }
  .cname b {
    font: 600 16px var(--font-score);
  }
  .cname small {
    color: var(--text-3);
    font-size: 12px;
  }
  .gt {
    margin: 0 0 8px;
    font: 600 11.5px var(--font-score);
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--text-3);
  }
  .gt small {
    margin-left: 6px;
    letter-spacing: 0;
    text-transform: none;
    font: 500 12px var(--font-ui);
  }
  .dim {
    margin: 0;
    color: var(--text-3);
    font-size: 12.5px;
  }
  .foot {
    padding-top: 2px;
  }
  .line {
    display: flex;
    gap: 8px;
    margin: 0;
    padding: 0 0 6px;
    list-style: none;
    overflow-x: auto;
    scrollbar-width: thin;
  }
  .step {
    flex: 0 0 auto;
    display: grid;
    align-content: start;
    gap: 4px;
    width: 148px;
    padding: 8px 10px;
    border: 1px dashed var(--seam-strong);
    border-top: 3px solid var(--c, var(--seam-strong));
    border-radius: var(--r-md);
    background: var(--panel);
  }
  .step.level {
    --c: var(--you);
  }
  .step.roll {
    --c: var(--objective);
  }
  .step.slowroll {
    --c: color-mix(in oklab, var(--objective) 60%, var(--win));
  }
  .step.hold {
    --c: var(--text-3);
  }
  .step.pivot {
    --c: var(--warn);
  }
  .st {
    font: 700 13px var(--font-score);
    font-variant-numeric: tabular-nums;
  }
  .act {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 6px;
    font-size: 12.5px;
    color: var(--c);
  }
  .lv {
    color: var(--text);
    font-family: var(--font-score);
  }
  .nt {
    color: var(--text-2);
    font-size: 12px;
    line-height: 1.4;
  }
  .eb {
    display: grid;
    gap: 6px;
  }
  .board {
    display: grid;
    grid-template-columns: 38px minmax(0, 1fr) auto;
    align-items: center;
    gap: 6px 12px;
    padding: 8px 10px;
    border: 1px dashed var(--seam-strong);
    border-radius: var(--r-md);
    background: var(--panel);
  }
  .us {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .tips {
    display: grid;
    gap: 5px;
    margin: 0;
    padding-left: 18px;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text-2);
  }
  @media (max-width: 640px) {
    .board {
      grid-template-columns: 38px minmax(0, 1fr);
    }
    .board .btn {
      grid-column: 2;
      justify-self: start;
    }
  }
</style>
