<script lang="ts">
  /**
   * Admin: writes a comp's guide. Difficulty, the stage-round plan (steps in time order), early
   * boards (units from the comp first, then any unit of the set, items per unit), tips and a custom
   * name per language. "Start from" fills the plan from the standard template and the boards from
   * the comp's measured boards. Save sends `tftGuide`; Delete sends it with no guide.
   */
  import { untrack } from 'svelte';
  import TftIcon from './TftIcon.svelte';
  import TftUnit from './TftUnit.svelte';
  import Icon from '../Icon.svelte';
  import Segmented from '../Segmented.svelte';
  import Select from '../Select.svelte';
  import { editContent } from '../../lib/content.svelte';
  import { _dicts, i18n, t } from '../../lib/i18n.svelte';
  import { LOCALES, type LangId } from '../../lib/locales';
  import type { TftComp, TftTierData } from '../../lib/tft';
  import { kindLabel, label, loadSet, setState } from '../../lib/tft.svelte';
  import {
    cleanGuide,
    earlyFromMeasured,
    emptyGuide,
    GUIDE_ACTIONS,
    GUIDE_DIFFICULTIES,
    GUIDE_LIMITS,
    guideIsEmpty,
    moveStep,
    pickText,
    planFromTemplate,
    sortPlan,
    STAGES,
    type TemplateKind,
  } from '../../lib/tft-guide';
  import { BUILDER_KINDS, pickItems, pickUnits } from '../../lib/tft-tools';
  import { errorText, toast } from '../../lib/state.svelte';
  import type { TftDifficulty, TftGuide } from '../../lib/types';
  import { en } from '../../lib/locales/en';
  import { tft } from '../../lib/tft.svelte';

  let { comp, data, patch, guide, kind, onclose }: { comp: TftComp; data: TftTierData; patch: string; guide: TftGuide | undefined; kind: TemplateKind | null; onclose: () => void } = $props();

  // The draft is a copy; the saved guide changes on Save only.
  let draft = $state<TftGuide>(untrack(() => structuredClone($state.snapshot(guide) ?? emptyGuide(data.patch || patch))));
  let lang = $state<LangId>(i18n.lang);
  let saving = $state(false);
  let confirmDelete = $state(false);

  const dataPatch = $derived(data.patch || patch);
  $effect(() => {
    const v = dataPatch;
    if (tft.index) untrack(() => loadSet(v));
  });
  const set = $derived(setState(dataPatch)?.data);

  const stageOptions = $derived(STAGES.map((s) => ({ value: s, label: s })));
  const actionOptions = GUIDE_ACTIONS.map((a) => ({ value: a, label: '' }));
  const langOptions = LOCALES.map((l) => ({ value: l.id, label: l.name }));

  /** Notes of a template in every language that has its own text (the others fall back to English). */
  const noteText = (key: string, l: LangId): string => {
    const own = (_dicts[l] as Record<string, string>)[key];
    const base = (en as Record<string, string>)[key];
    return l === 'en' || (own && own !== base) ? (own ?? '') : '';
  };
  function fromTemplate() {
    if (kind) draft.plan = planFromTemplate(kind, noteText);
  }
  function fromMeasured() {
    draft.early = earlyFromMeasured(comp);
    sel = null;
  }

  // ---- plan
  function addStep() {
    const last = draft.plan.at(-1);
    draft.plan = [...draft.plan, { stage: last?.stage ?? '2-1', action: 'level', level: null, note: {} }];
  }
  const setStage = (i: number, v: string) => {
    draft.plan[i].stage = v;
    draft.plan = sortPlan(draft.plan);
  };
  const noteOf = (i: number) => draft.plan[i].note[lang] ?? '';
  function setNote(i: number, v: string) {
    draft.plan[i].note = { ...draft.plan[i].note, [lang]: v };
  }
  const placeholder = (map: Record<string, string>) => (lang !== 'en' ? pickText(map, lang) : '');

  // ---- early boards
  let sel = $state<{ b: number; unit: string } | null>(null);
  let uq = $state<Record<number, string>>({});
  let iq = $state('');
  let ikind = $state<(typeof BUILDER_KINDS)[number]>('item');
  const compUnits = $derived([...new Set([...(comp.builds[0]?.core ?? []), ...(comp.builds[0]?.flex ?? []), ...comp.keyUnits.map((k) => k.unit)])]);

  function addBoard() {
    const last = draft.early.at(-1);
    draft.early = [...draft.early, { stage: last ? (STAGES[STAGES.indexOf(last.stage) + 1] ?? last.stage) : '2-1', units: [], items: {} }];
  }
  function addUnit(b: number, u: string) {
    const board = draft.early[b];
    if (board.units.includes(u) || board.units.length >= GUIDE_LIMITS.units) return;
    board.units = [...board.units, u];
  }
  function removeUnit(b: number, u: string) {
    const board = draft.early[b];
    board.units = board.units.filter((x) => x !== u);
    delete board.items[u];
    if (sel?.b === b && sel.unit === u) sel = null;
  }
  function addItem(id: string) {
    if (!sel) return;
    const board = draft.early[sel.b];
    const have = board.items[sel.unit] ?? [];
    if (have.length < GUIDE_LIMITS.items) board.items = { ...board.items, [sel.unit]: [...have, id] };
  }
  function removeItem(i: number) {
    if (!sel) return;
    const board = draft.early[sel.b];
    board.items = { ...board.items, [sel.unit]: (board.items[sel.unit] ?? []).filter((_, k) => k !== i) };
  }
  const found = (b: number) => {
    const q = (uq[b] ?? '').trim();
    if (!q) return [];
    return pickUnits(set, [], null, q, (u) => label('unit', u), (id) => label('trait', id))
      .map((u) => u.unit)
      .filter((u) => !draft.early[b].units.includes(u))
      .sort((a, c) => Number(compUnits.includes(c)) - Number(compUnits.includes(a)))
      .slice(0, 14);
  };
  const foundItems = $derived(sel ? pickItems(set, ikind, iq, (id) => label('item', id)).slice(0, 40) : []);

  // ---- tips and name
  const tipsText = $derived((draft.tips[lang] ?? []).join('\n'));
  const setTips = (v: string) => (draft.tips = { ...draft.tips, [lang]: v.split('\n') });

  async function save() {
    saving = true;
    try {
      const clean = cleanGuide({ ...draft, patch: dataPatch });
      await editContent({ kind: 'tftGuide', compId: comp.id, guide: guideIsEmpty(clean) ? null : clean });
      toast(guideIsEmpty(clean) ? t('tft.g.deleted') : t('tft.g.saved'), 'good');
      onclose();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      saving = false;
    }
  }
  async function remove() {
    saving = true;
    try {
      await editContent({ kind: 'tftGuide', compId: comp.id, guide: null });
      toast(t('tft.g.deleted'), 'good');
      onclose();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      saving = false;
    }
  }
</script>

<section class="ed" aria-label={t('tft.g.edit')}>
  <header class="eh">
    <h4>{t('tft.g.edit')}</h4>
    <div class="lg"><Select label={t('tft.g.e.lang')} value={lang} options={langOptions} onchange={(v) => (lang = v)} /></div>
    <span class="dim">{t('tft.g.e.patchNote', dataPatch)}</span>
  </header>

  <div class="row">
    <span class="lbl">{t('tft.g.diff')}</span>
    <Segmented
      label={t('tft.g.diff')}
      value={(draft.difficulty ?? 'none') as TftDifficulty | 'none'}
      options={[{ value: 'none', label: t('tft.g.e.noDiff') }, ...GUIDE_DIFFICULTIES.map((d) => ({ value: d, label: t(`tft.g.diff.${d}`) }))]}
      onchange={(v) => (draft.difficulty = v === 'none' ? null : v)}
    />
  </div>

  <label class="row">
    <span class="lbl">{t('tft.g.e.name')}</span>
    <input class="field" maxlength={GUIDE_LIMITS.text} placeholder={placeholder(draft.name) || t('tft.g.e.namePh')} value={draft.name[lang] ?? ''} oninput={(e) => (draft.name = { ...draft.name, [lang]: e.currentTarget.value })} />
  </label>

  <div class="sect">
    <div class="sh">
      <h5>{t('tft.g.plan')}</h5>
      <button class="btn sm" disabled={!kind} onclick={fromTemplate}>{t('tft.g.e.std')}</button>
    </div>
    {#each draft.plan as s, i (i)}
      <div class="step">
        <div class="c-stage"><Select label={t('tft.g.e.stage')} value={s.stage} options={stageOptions} onchange={(v) => setStage(i, v)} /></div>
        <div class="c-act">
          <Select label={t('tft.g.e.action')} value={s.action} options={actionOptions.map((a) => ({ value: a.value, label: t(`tft.g.act.${a.value}`) }))} onchange={(v) => (s.action = v)} />
        </div>
        {#if s.action === 'level'}
          <input class="field c-lv" type="number" min="1" max="11" aria-label={t('tft.g.e.level')} placeholder={t('tft.g.e.level')} value={s.level ?? ''} oninput={(e) => (s.level = e.currentTarget.value ? Number(e.currentTarget.value) : null)} />
        {:else}<span class="c-lv"></span>{/if}
        <input class="field c-note" maxlength={GUIDE_LIMITS.text} aria-label={t('tft.g.e.note')} placeholder={placeholder(s.note) || t('tft.g.e.note')} value={noteOf(i)} oninput={(e) => setNote(i, e.currentTarget.value)} />
        <span class="c-btn">
          <button class="icon-btn sm" title={t('tft.g.e.up')} aria-label={t('tft.g.e.up')} onclick={() => (draft.plan = moveStep(draft.plan, i, -1))}><Icon name="chevron-down" size={14} /></button>
          <button class="icon-btn sm" title={t('tft.g.e.down')} aria-label={t('tft.g.e.down')} onclick={() => (draft.plan = moveStep(draft.plan, i, 1))}><Icon name="chevron-down" size={14} /></button>
          <button class="icon-btn sm" title={t('tft.g.e.remove')} aria-label={t('tft.g.e.remove')} onclick={() => (draft.plan = draft.plan.filter((_, k) => k !== i))}><Icon name="close" size={14} /></button>
        </span>
      </div>
    {:else}
      <p class="dim">{t('tft.g.e.noSteps')}</p>
    {/each}
    <button class="btn sm ghost" disabled={draft.plan.length >= GUIDE_LIMITS.plan} onclick={addStep}><Icon name="plus" size={14} />{t('tft.g.e.addStep')}</button>
  </div>

  <div class="sect">
    <div class="sh">
      <h5>{t('tft.g.early')}</h5>
      <button class="btn sm" onclick={fromMeasured}>{t('tft.g.e.measured')}</button>
    </div>
    {#each draft.early as b, bi (bi)}
      <div class="eb">
        <div class="ebh">
          <div class="c-stage"><Select label={t('tft.g.e.stage')} value={b.stage} options={stageOptions} onchange={(v) => (b.stage = v)} /></div>
          <button class="icon-btn sm" title={t('tft.g.e.removeBoard')} aria-label={t('tft.g.e.removeBoard')} onclick={() => ((draft.early = draft.early.filter((_, k) => k !== bi)), (sel = null))}><Icon name="trash" size={14} /></button>
        </div>
        <div class="us">
          {#each b.units as u (u)}
            <span class="uw" class:on={sel?.b === bi && sel.unit === u}>
              <button class="ub" title={t('tft.g.e.itemsOf', label('unit', u))} onclick={() => (sel = { b: bi, unit: u })}><TftUnit id={u} size={34} items={b.items[u] ?? []} /></button>
              <button class="x" title={t('tft.g.e.remove')} aria-label={t('tft.g.e.remove')} onclick={() => removeUnit(bi, u)}><Icon name="close" size={10} /></button>
            </span>
          {/each}
        </div>
        <div class="quick" aria-label={t('tft.g.e.compUnits')}>
          <span class="dim">{t('tft.g.e.compUnits')}</span>
          {#each compUnits.filter((u) => !b.units.includes(u)) as u (u)}
            <button class="qb" title={label('unit', u)} onclick={() => addUnit(bi, u)}><TftUnit id={u} size={26} bare /></button>
          {/each}
        </div>
        <input class="field" placeholder={t('tft.g.e.searchUnit')} aria-label={t('tft.g.e.searchUnit')} value={uq[bi] ?? ''} oninput={(e) => (uq = { ...uq, [bi]: e.currentTarget.value })} />
        {#if (uq[bi] ?? '').trim()}
          <div class="quick">
            {#each found(bi) as u (u)}<button class="qb" title={label('unit', u)} onclick={() => addUnit(bi, u)}><TftUnit id={u} size={26} bare /></button>{:else}<span class="dim">{set ? '' : t('tft.g.e.noSet')}</span>{/each}
          </div>
        {/if}
        {#if sel?.b === bi}
          <div class="items">
            <b>{t('tft.g.e.itemsOf', label('unit', sel.unit))}</b>
            <span class="have">{#each b.items[sel.unit] ?? [] as it, i (i)}<button class="qb" title={`${label('item', it)} - ${t('tft.g.e.remove')}`} onclick={() => removeItem(i)}><TftIcon kind="item" id={it} size={24} /></button>{/each}</span>
            <div class="ip">
              <div class="ik"><Select label={t('tft.g.e.searchItem')} value={ikind} options={BUILDER_KINDS.map((k) => ({ value: k, label: kindLabel(k) }))} onchange={(v) => (ikind = v)} /></div>
              <input class="field" placeholder={t('tft.g.e.searchItem')} aria-label={t('tft.g.e.searchItem')} bind:value={iq} />
            </div>
            <div class="quick">{#each foundItems as it (it)}<button class="qb" title={label('item', it)} onclick={() => addItem(it)}><TftIcon kind="item" id={it} size={26} /></button>{:else}<span class="dim">{set ? '' : t('tft.g.e.noSet')}</span>{/each}</div>
          </div>
        {/if}
      </div>
    {:else}
      <p class="dim">{t('tft.g.e.noBoards')}</p>
    {/each}
    <button class="btn sm ghost" disabled={draft.early.length >= GUIDE_LIMITS.early} onclick={addBoard}><Icon name="plus" size={14} />{t('tft.g.e.addBoard')}</button>
  </div>

  <label class="sect">
    <h5>{t('tft.g.tips')}</h5>
    <textarea class="field" rows="5" aria-label={t('tft.g.e.tips')} placeholder={t('tft.g.e.tips')} value={tipsText} oninput={(e) => setTips(e.currentTarget.value)}></textarea>
  </label>

  <footer class="ef">
    <button class="btn primary" disabled={saving} onclick={save}>{t('tft.g.e.save')}</button>
    <button class="btn" disabled={saving} onclick={onclose}>{t('tft.g.e.cancel')}</button>
    {#if guide}
      {#if confirmDelete}
        <span class="dim">{t('tft.g.e.deleteSure')}</span>
        <button class="btn danger solid" disabled={saving} onclick={remove}>{t('tft.g.e.delete')}</button>
        <button class="btn ghost" onclick={() => (confirmDelete = false)}>{t('tft.g.e.cancel')}</button>
      {:else}
        <button class="btn danger" disabled={saving} onclick={() => (confirmDelete = true)}><Icon name="trash" size={14} />{t('tft.g.e.delete')}</button>
      {/if}
    {/if}
  </footer>
</section>

<style>
  .ed {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    padding: 12px 14px 14px;
    border: 1.5px dashed color-mix(in oklab, var(--objective) 55%, var(--seam-strong));
    border-radius: var(--r-lg);
    background: color-mix(in oklab, var(--objective) 4%, var(--bg-sunk));
  }
  .eh {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
  }
  .eh h4 {
    margin: 0;
    font: 600 15px var(--font-score);
  }
  .lg {
    width: 150px;
  }
  .dim {
    color: var(--text-3);
    font-size: 12px;
  }
  .row {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
  }
  .row :global(.seg) {
    justify-self: start;
  }
  .lbl,
  h5 {
    margin: 0;
    font: 600 11.5px var(--font-score);
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--text-3);
  }
  .sect {
    display: grid;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--seam);
  }
  .sh {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .step {
    display: grid;
    grid-template-columns: 84px 130px 70px minmax(120px, 1fr) auto;
    gap: 6px;
    align-items: center;
  }
  .c-btn {
    display: flex;
  }
  .c-btn :global(.icon-btn:first-child svg) {
    transform: rotate(180deg);
  }
  .eb {
    display: grid;
    gap: 8px;
    padding: 10px;
    border: 1px dashed var(--seam-strong);
    border-radius: var(--r-md);
    background: var(--panel);
  }
  .ebh {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .ebh .c-stage {
    width: 90px;
  }
  .us,
  .quick,
  .have {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  .uw {
    position: relative;
    border-radius: var(--r-sm);
  }
  .uw.on {
    outline: 2px solid var(--you);
    outline-offset: 2px;
  }
  .ub,
  .qb {
    display: inline-flex;
    padding: 1px;
    border-radius: var(--r-sm);
  }
  .qb:hover {
    background: var(--panel-3);
  }
  .x {
    position: absolute;
    top: -4px;
    right: -5px;
    display: grid;
    place-items: center;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    background: var(--panel-3);
    color: var(--text-2);
    box-shadow: 0 0 0 1px var(--seam-strong);
  }
  .items {
    display: grid;
    gap: 6px;
    padding: 8px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
  }
  .have {
    min-height: 26px;
  }
  .ip {
    display: grid;
    grid-template-columns: 150px minmax(0, 1fr);
    gap: 6px;
  }
  textarea.field {
    resize: vertical;
    min-height: 90px;
    line-height: 1.45;
  }
  .ef {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--seam);
  }
  @media (max-width: 720px) {
    .row {
      grid-template-columns: minmax(0, 1fr);
    }
    .step {
      grid-template-columns: 84px minmax(0, 1fr) 70px auto;
    }
    .step .c-note {
      grid-column: 1 / -1;
      grid-row: 2;
    }
  }
</style>
