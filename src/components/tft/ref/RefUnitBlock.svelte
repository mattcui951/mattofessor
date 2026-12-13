<script lang="ts">
  /** A unit's stats (health and attack damage per star, the rest in a grid) and its ability, from the reference file. */
  import Img from '../../Img.svelte';
  import RichText from '../../RichText.svelte';
  import { t } from '../../../lib/i18n.svelte';
  import { refData } from '../../../lib/tft.svelte';
  import { refUnit, unitStatRows, type RefUnitStats } from '../../../lib/tft-ref';
  import RefNote from './RefNote.svelte';

  let { id, compact = false, note = false }: { id: string; compact?: boolean; note?: boolean } = $props();
  const u = $derived(refUnit(refData(), id));
  const stars = $derived.by(() => {
    const s = (u?.stats ?? {}) as RefUnitStats;
    return (['hp', 'ad'] as const).filter((k) => Array.isArray(s[k]) && (s[k] as number[]).length > 1).map((k) => ({ key: k, vals: s[k] as number[] }));
  });
  const rest = $derived(unitStatRows(u?.stats).filter((r) => !stars.some((s) => s.key === r.key)));
</script>

{#if u}
  <div class="rub" class:compact>
    {#if !compact && u.role}<p class="role">{u.role}</p>{/if}
    {#if stars.length || rest.length}
      <section>
        <h5>{t('tft.ref.stats')}</h5>
        {#if stars.length}
          <table class="st">
            <thead><tr><th></th>{#each stars[0].vals as _, i (i)}<th scope="col">{'★'.repeat(i + 1)}</th>{/each}</tr></thead>
            <tbody>
              {#each stars as s (s.key)}<tr><th scope="row">{t(`tft.stat.${s.key}`)}</th>{#each s.vals as v, i (i)}<td class="num">{v}</td>{/each}</tr>{/each}
            </tbody>
          </table>
        {/if}
        {#if rest.length}
          <dl>
            {#each rest as r (r.key)}<dt>{t(`tft.stat.${r.key}`)}</dt><dd class="num">{r.value}</dd>{/each}
          </dl>
        {/if}
      </section>
    {/if}
    {#if u.ability}
      <section>
        <h5>{t('tft.ref.ability')}</h5>
        <div class="ab">
          {#if u.ability.icon}<Img src={u.ability.icon} size={compact ? 30 : 40} />{/if}
          <b>{u.ability.name}</b>
        </div>
        {#if u.ability.text}<RichText text={u.ability.text} />{/if}
      </section>
    {/if}
    {#if note}<RefNote kind="unit" texts={[u.role, u.ability?.name, u.ability?.text]} />{/if}
  </div>
{/if}

<style>
  .rub {
    display: grid;
    gap: 10px;
  }
  .compact {
    gap: 8px;
  }
  .rub:not(.compact) {
    grid-template-columns: minmax(190px, 250px) minmax(0, 1fr);
    gap: 10px 28px;
    align-items: start;
  }
  .role {
    grid-column: 1 / -1;
    margin: 0;
    color: var(--text-2);
    font-weight: 600;
  }
  .rub:not(.compact) > :global(.rn) {
    grid-column: 1 / -1;
  }
  @container (max-width: 560px) {
    .rub:not(.compact) {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  h5 {
    margin: 0 0 4px;
    font: 600 10.5px var(--font-score);
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--text-3);
  }
  .st {
    border-collapse: collapse;
    width: 100%;
    margin-bottom: 4px;
    font-size: 12.5px;
  }
  .st th {
    padding: 1px 6px 1px 0;
    text-align: right;
    font-weight: 600;
    color: var(--rar-gold);
    font-size: 10.5px;
    letter-spacing: -1px;
  }
  .st th[scope='row'] {
    text-align: left;
    color: var(--text-3);
    font: 500 12.5px var(--font-ui);
    letter-spacing: 0;
    white-space: nowrap;
  }
  .st td {
    padding: 1px 0 1px 6px;
    text-align: right;
    font-weight: 600;
  }
  dl {
    display: grid;
    grid-template-columns: auto auto auto auto;
    justify-content: space-between;
    gap: 2px 14px;
    margin: 0;
    font-size: 12.5px;
  }
  dt {
    color: var(--text-3);
  }
  dd {
    margin: 0;
    text-align: right;
    font-weight: 600;
  }
  .ab {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 4px;
  }
  .ab b {
    font: 600 13.5px var(--font-score);
  }
</style>
