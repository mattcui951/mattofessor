<script lang="ts">
  /**
   * The hover card of a TFT unit, trait, item or augment, drawn by `HoverLayer`: the reference
   * texts of `<patch>/ref/<lang>.json` (what it does, with numbers). Never HTML, pointer-events off.
   */
  import RichText from '../RichText.svelte';
  import RefItemBlock from './ref/RefItemBlock.svelte';
  import RefNote from './ref/RefNote.svelte';
  import RefTraitBlock from './ref/RefTraitBlock.svelte';
  import RefUnitBlock from './ref/RefUnitBlock.svelte';
  import TftIcon from './TftIcon.svelte';
  import { t } from '../../lib/i18n.svelte';
  import { COST_COLOR } from '../../lib/tft';
  import { kindLabel, label, refData } from '../../lib/tft.svelte';
  import { refAugment, refItem, refTrait, refUnit, type RefTarget } from '../../lib/tft-ref';

  let { target, note = '' }: { target: RefTarget; note?: string } = $props();
  const ref = $derived(refData());
  const u = $derived(target.kind === 'unit' ? refUnit(ref, target.id) : undefined);
  const tr = $derived(target.kind === 'trait' ? refTrait(ref, target.id) : undefined);
  const it = $derived(target.kind === 'item' ? refItem(ref, target.id) : undefined);
  const au = $derived(target.kind === 'augment' ? refAugment(ref, target.id) : undefined);
  const name = $derived(u?.name || tr?.name || it?.name || au?.name || label(target.kind, target.id));
</script>

<div class="trc">
  <div class="top">
    <TftIcon kind={target.kind} id={target.id} size={target.kind === 'unit' ? 40 : 34} round={target.kind === 'augment'} title="" tip={false} />
    <div class="ttl">
      <b>{name}</b>
      {#if u}
        <small><span class="cost" style="color:{COST_COLOR[u.cost] ?? 'var(--text-3)'}">{t('tft.costN', u.cost)}</span>{#if u.role}<span class="sep">·</span>{u.role}{/if}</small>
      {:else if tr}
        <small>{tr.kind ? t(`tft.traitKind.${tr.kind}`) : ''}{#if target.count != null}<span class="sep">·</span>{t('tft.ref.unitsActive', target.count)}{/if}</small>
      {:else if it}
        <small>{kindLabel(it.kind ?? 'item')}</small>
      {:else if au}
        <small>{#if au.tier}<span class="rar-{au.tier}">{t(`tft.augTier.${au.tier}`)}</span>{/if}</small>
      {/if}
    </div>
  </div>
  {#if u}
    {#if u.traits?.length}
      <div class="tchips">
        {#each u.traits as id (id)}<span class="tch"><TftIcon kind="trait" {id} size={14} title="" tip={false} />{refTrait(ref, id)?.name || label('trait', id)}</span>{/each}
      </div>
    {/if}
    <RefUnitBlock id={target.id} compact />
  {:else if tr}
    <RefTraitBlock id={target.id} count={target.count} compact />
  {:else if it}
    <RefItemBlock id={target.id} recipe />
  {:else if au?.text}
    <RichText text={au.text} />
  {/if}
  {#if note}<p class="nt">{note}</p>{/if}
  <RefNote kind={target.kind} texts={u ? [u.role, u.ability?.name, u.ability?.text] : tr ? [tr.text, ...(tr.breakpoints ?? []).map((b) => b.text)] : [it?.text ?? au?.text]} />
</div>

<style>
  .trc {
    display: grid;
    gap: 8px;
  }
  .top {
    display: flex;
    gap: 10px;
    align-items: center;
  }
  .ttl {
    display: grid;
    line-height: 1.3;
    min-width: 0;
  }
  .ttl b {
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .ttl small {
    color: var(--text-3);
    font: 600 11px var(--font-score);
    letter-spacing: 0.04em;
  }
  .sep {
    margin: 0 5px;
  }
  .cost {
    font-weight: 700;
  }
  .tchips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .tch {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 20px;
    padding: 0 7px 0 3px;
    border-radius: var(--r-md);
    background: var(--panel-3);
    color: var(--text-2);
    font-size: 11.5px;
  }
  .nt {
    margin: 0;
    color: var(--text-3);
    font-size: 11.5px;
  }
  .trc > :global(*:not(.top):not(.tchips)) {
    border-top: 1px solid var(--seam);
    padding-top: 8px;
  }
</style>
