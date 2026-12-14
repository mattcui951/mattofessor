<script lang="ts">
  /**
   * TFT reference tables for the set of the picked patch: shop odds, pool sizes, XP, gold, augment odds and
   * the set mechanic. Each shows where its numbers come from (links open in the browser), the day they were
   * checked and the note on them; less certain numbers are marked. All bundled, nothing is fetched.
   */
  import '../components/tft/tft.css';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import Icon from '../components/Icon.svelte';
  import TftToolFrame from '../components/tft/TftToolFrame.svelte';
  import { day, dec } from '../lib/format';
  import { t } from '../lib/i18n.svelte';
  import { COST_COLOR } from '../lib/tft';
  import { savedPick, savePick, tft } from '../lib/tft.svelte';
  import { tftPage } from '../lib/tft-page.svelte';
  import { tftTablesBySet, tftTablesFor, type TftTable } from '../lib/tft-tables';
  import { uncertaintyOf } from '../lib/tft-tables/display';

  let chosen = $state<string | undefined>();
  const page = tftPage('tftTables', () => ({ patch: chosen }), {});
  $effect(() => {
    if (page.patch) page.sync({ name: 'tftTables' });
  });
  function pickPatch(p: string) {
    chosen = p;
    savePick({ ...savedPick(), patch: p });
  }
  const setNo = $derived(tft.index?.patches.find((p) => p.patch === page.patch)?.set);
  // On a first launch without a connection, label the bundled tables with their own patch.
  const bundled = $derived(!tft.index && tft.indexError ? Object.values(tftTablesBySet).at(-1) : undefined);
  const tables = $derived(setNo == null ? bundled : tftTablesFor(setNo));
  const list = $derived(tables ? ([tables.shopOdds, tables.pool, tables.xp, tables.gold, tables.augments, tables.unlockables].filter(Boolean) as TftTable[]) : []);

  /** The best level for a cost: the level(s) with its highest chance (none when it never shows). */
  function bestLevels(rows: { level: number; odds: Record<string, number> }[], cost: number): number[] {
    const max = Math.max(...rows.map((r) => r.odds[cost] ?? 0));
    return max > 0 ? rows.filter((r) => (r.odds[cost] ?? 0) === max).map((r) => r.level) : [];
  }
  const TITLE: Record<string, string> = { shopOdds: 'tft.tbShop', pool: 'tft.tbPool', xp: 'tft.tbXp', gold: 'tft.tbGold', augments: 'tft.tbAugments', unlockables: 'tft.tbMechanic' };
  function jump(event: MouseEvent, id: string) {
    event.preventDefault();
    const table = document.getElementById(`tbl-${id}`);
    table?.focus({ preventScroll: true });
    table?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  }
</script>

{#snippet mark(on: boolean)}{#if on}<span class="unsure" title={t('tft.tbUnsure')} aria-label={t('tft.tbUnsure')}>?</span>{/if}{/snippet}

<TftToolFrame {page} title={t('tft.tablesTitle')} note={t('tft.tablesNote')} {pickPatch} {bundled}>
  {#if !tables}
    <div class="empty"><Icon name="grid" size={30} /><h3>{t('tft.tbNone', setNo ?? '')}</h3><p>{t('tft.tbNoneHint')}</p></div>
  {:else}
    <nav class="jump" aria-label={t('tft.tablesTitle')}>
      {#each list as tb (tb.id)}<a href={`#tbl-${tb.id}`} onclick={(event) => jump(event, tb.id)}>{t(TITLE[tb.id])}</a>{/each}
    </nav>
    <div class="tables">
      {#each list as tb (tb.id)}
        {@const u = uncertaintyOf(tb)}
        <section class="tb" id={`tbl-${tb.id}`} aria-labelledby={`tbl-title-${tb.id}`} tabindex="-1">
          <h3 id={`tbl-title-${tb.id}`}>{t(TITLE[tb.id])}{#if u.table}<span class="tag" title={t('tft.tbUnsure')}>{t('tft.tbSingle')}</span>{/if}</h3>

          {#if tb.id === 'shopOdds'}
            <div class="scrollx">
              <table class="tt grid" aria-label={t('tft.tbShop')}>
                <thead>
                  <tr><th>{t('tft.tbLevel')}</th>{#each tb.costs as c (c)}<th style="--c:{COST_COLOR[c] ?? 'var(--text-3)'}"><span class="costh"><i></i>{t('tft.costN', c)}</span></th>{/each}</tr>
                </thead>
                <tbody>
                  {#each tb.rows as r (r.level)}
                    <tr>
                      <th class="lv">{r.level}</th>
                      {#each tb.costs as c (c)}
                        {@const v = r.odds[c] ?? 0}
                        {@const best = bestLevels(tb.rows, c).includes(r.level)}
                        <td class:best class:zero={v === 0} style:--p={v / 100} title={best ? t('tft.tbBest', c) : ''}>
                          <span class="bar"></span><span class="v">{v === 0 ? '-' : `${v}%`}</span>{#if best}<span class="sr"> {t('tft.tbBest', c)}</span>{/if}
                        </td>
                      {/each}
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
            <p class="tft-note">{t('tft.tbBestNote')}</p>
          {:else if tb.id === 'pool'}
            <table class="tt" aria-label={t('tft.tbPool')}>
              <thead><tr><th>{t('tft.cost')}</th><th>{t('tft.tbCopies')}</th><th>{t('tft.tbBaseUnits')}</th><th>{t('tft.tbUnlockable')}</th><th>{t('tft.tbTotalCopies')}</th></tr></thead>
              <tbody>
                {#each tb.rows as r (r.cost)}
                  <tr>
                    <td><span class="costh" style="--c:{COST_COLOR[r.cost] ?? 'var(--text-3)'}"><i></i>{t('tft.costN', r.cost)}</span></td>
                    <td>{r.copiesPerUnit}</td><td>{r.baseUnits}</td><td>{r.unlockableUnits}</td>
                    <td title={t('tft.tbTotalTip', r.copiesPerUnit, r.baseUnits, r.copiesPerUnit * r.baseUnits)}>{r.copiesPerUnit * r.baseUnits}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          {:else if tb.id === 'xp'}
            {@const total = (lvl: number) => tb.xpToNext.filter((x) => x.level < lvl).reduce((s, x) => s + x.xp, 0)}
            <table class="tt" aria-label={t('tft.tbXp')}>
              <thead><tr><th>{t('tft.tbLevel')}</th><th>{t('tft.tbXpToNext')}</th><th>{t('tft.tbXpTotal')}</th></tr></thead>
              <tbody>
                {#each tb.xpToNext as x (x.level)}
                  <tr><td>{x.level} <span class="arrow">→</span> {x.level + 1}</td><td>{x.xp}</td><td>{total(x.level + 1)}</td></tr>
                {/each}
              </tbody>
            </table>
            <dl class="facts">
              <div><dt>{t('tft.tbMaxLevel')}</dt><dd class="num">{tb.maxLevel}</dd></div>
              <div><dt>{t('tft.tbBuyXp')}{@render mark(u.fields.includes('buyXp'))}</dt><dd class="num">{t('tft.tbBuyXpV', tb.buyXp.gold, tb.buyXp.xp)}</dd></div>
              <div><dt>{t('tft.tbPassiveXp')}{@render mark(u.fields.includes('passiveXp'))}</dt><dd class="num">{tb.passiveXpPerRound}</dd></div>
            </dl>
          {:else if tb.id === 'gold'}
            <dl class="facts">
              <div><dt>{t('tft.tbBaseIncome')}</dt><dd class="num">{tb.baseIncome}</dd></div>
              <div><dt>{t('tft.tbWinBonus')}</dt><dd class="num">+{tb.winBonus}</dd></div>
              <div><dt>{t('tft.tbInterest')}</dt><dd class="num">{t('tft.tbInterestV', tb.interest.goldPerStep, tb.interest.step, tb.interest.cap)}</dd></div>
            </dl>
            <div class="two">
              <table class="tt" aria-label={t('tft.tbEarly')}>
                <thead><tr><th>{t('tft.tbEarly')}{@render mark(u.fields.includes('earlyIncome'))}</th><th>{t('tft.tbGoldCol')}</th></tr></thead>
                <tbody>{#each tb.earlyIncome as r (r.round)}<tr><td>{r.round}</td><td>{r.gold}</td></tr>{/each}</tbody>
              </table>
              <table class="tt" aria-label={t('tft.tbStreak')}>
                <thead><tr><th>{t('tft.tbStreak')}{@render mark(u.fields.includes('streak'))}</th><th>{t('tft.tbGoldCol')}</th></tr></thead>
                <tbody>{#each tb.streak as r (r.minStreak)}<tr><td>{t('tft.tbStreakN', r.minStreak)}</td><td>+{r.gold}</td></tr>{/each}</tbody>
              </table>
            </div>
            <table class="tt" aria-label={t('tft.tbInterest')}>
              <thead><tr><th>{t('tft.tbGoldHeld')}</th><th>{t('tft.tbInterestGold')}</th></tr></thead>
              <tbody>
                {#each Array.from({ length: tb.interest.cap + 1 }, (_, i) => i) as i (i)}
                  <tr><td>{i === 0 ? t('tft.tbUnder', tb.interest.step) : i === tb.interest.cap ? t('tft.tbOrMore', i * tb.interest.step) : t('tft.tbRange', i * tb.interest.step, i * tb.interest.step + tb.interest.step - 1)}</td><td>+{i * tb.interest.goldPerStep}</td></tr>
                {/each}
              </tbody>
            </table>
          {:else if tb.id === 'augments'}
            {@const scale = Math.ceil(Math.max(1, ...tb.tierPatterns.map((pattern) => pattern.chance)))}
            <dl class="facts"><div><dt>{t('tft.tbRounds')}{@render mark(u.fields.includes('rounds'))}</dt><dd class="num">{tb.rounds.join(', ')}</dd></div></dl>
            <table class="tt" aria-label={t('tft.tbAugments')}>
              <thead><tr><th>{t('tft.tbPicks')}</th><th>{t('tft.tbChance')}</th></tr></thead>
              <tbody>
                {#each tb.tierPatterns as p (p.picks.join())}
                  <tr>
                    <td class="who">{#each p.picks as x, i (i)}<span class="aug {x.toLowerCase()}">{t(`tft.augTier.${x.toLowerCase()}`)}</span>{/each}</td>
                    <td class="pct" style:--p={p.chance / scale}><span class="bar"></span><span class="v">{dec(p.chance, 2)}%</span></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          {:else if tb.id === 'unlockables'}
            <dl class="facts">
              <div><dt>{t('tft.tbMinAppear')}</dt><dd class="num">{tb.minAppearancePercent}%</dd></div>
              <div><dt>{t('tft.tbNormalAt')}</dt><dd class="num">{tb.normalWeightAtPlayers}</dd></div>
              <div><dt>{t('tft.tbLegendCopies')}</dt><dd class="num">{tb.legendaryCopies}</dd></div>
            </dl>
          {/if}

          {#if tb.note}<p class="tnote" class:warn={u.table || u.fields.length > 0}><Icon name={u.table ? 'warn' : 'news'} size={14} /><span>{tb.note}</span></p>{/if}
          <footer>
            <b>{t('tft.tbSources')}</b>
            <ul>
              {#each tb.source as s (s.url)}
                <li><button class="link" onclick={() => openUrl(s.url)} title={s.url}><Icon name="open" size={12} />{s.title}</button><small>{t('tft.tbChecked', day(s.checked))}{s.patch ? ` · ${t('tft.tbPatch', s.patch)}` : ''}</small></li>
              {/each}
            </ul>
          </footer>
        </section>
      {/each}
    </div>
  {/if}
</TftToolFrame>

<style>
  .jump {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 6px;
    padding: 10px 0 2px;
  }
  .jump a {
    padding: 4px 10px;
    border-radius: var(--r-md);
    background: var(--panel);
    color: var(--text-2);
    font-size: 12.5px;
    font-weight: 600;
    text-decoration: none;
  }
  .jump a:hover {
    background: var(--panel-3);
    color: var(--text);
  }
  .tables {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr));
    gap: 10px;
    padding-top: 10px;
    max-width: 1320px;
    align-items: start;
  }
  .tb {
    display: grid;
    gap: 8px;
    min-width: 0;
    padding: 12px 14px;
    background: var(--panel);
    border-radius: var(--r-lg);
    scroll-margin-top: 8px;
  }
  .tb:first-child {
    grid-column: 1 / -1;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    font: 600 15px var(--font-score);
  }
  .tag {
    padding: 1px 6px;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--warn) 16%, transparent);
    color: var(--warn);
    font: 600 11px var(--font-ui);
  }
  .unsure {
    display: inline-grid;
    place-items: center;
    width: 15px;
    height: 15px;
    margin-left: 5px;
    border-radius: 50%;
    background: color-mix(in oklab, var(--warn) 22%, transparent);
    color: var(--warn);
    font: 700 10px var(--font-score);
    cursor: help;
  }
  .scrollx {
    overflow-x: auto;
  }
  .tb :global(.tt:not(.grid)) {
    max-width: 560px;
  }
  .tb th {
    white-space: normal;
  }
  .grid th,
  .grid td {
    text-align: center;
  }
  .grid th.lv {
    font: 600 13px var(--font-score);
    color: var(--text);
    text-transform: none;
    letter-spacing: 0;
  }
  .costh {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-2);
  }
  .costh i {
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: var(--c);
  }
  .grid td {
    position: relative;
    padding: 0;
    height: 30px;
    min-width: 72px;
  }
  .grid td .bar,
  .pct .bar {
    position: absolute;
    inset: 3px auto 3px 3px;
    width: calc((100% - 6px) * var(--p, 0));
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--you) 20%, transparent);
  }
  .grid td .v {
    position: relative;
  }
  .grid td.zero {
    color: var(--text-3);
    font-weight: 500;
  }
  .grid td.best {
    color: var(--text);
    box-shadow: inset 0 0 0 2px var(--win);
    border-radius: var(--r-sm);
  }
  .grid td.best .bar {
    background: color-mix(in oklab, var(--win) 32%, transparent);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .arrow {
    color: var(--text-3);
    margin: 0 2px;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
  }
  .facts > div {
    display: grid;
    gap: 2px;
    padding: 6px 12px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
  }
  .facts dt {
    font: 600 11px var(--font-score);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-3);
  }
  .facts dd {
    margin: 0;
    font-size: 15px;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(160px, 100%), 1fr));
    gap: 14px;
  }
  .pct {
    position: relative;
    min-width: 120px;
  }
  .who {
    flex-wrap: wrap;
  }
  .pct .v {
    position: relative;
  }
  .aug {
    --tone: var(--text-2);
    display: inline-block;
    margin-right: 4px;
    padding: 1px 7px;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--tone) 16%, var(--panel-3));
    color: var(--tone);
    font: 600 11.5px var(--font-ui);
  }
  .aug.silver {
    --tone: var(--rar-silver);
  }
  .aug.gold {
    --tone: var(--rar-gold);
  }
  .aug.prismatic {
    --tone: var(--rar-prismatic);
  }
  .tnote {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    padding: 8px 10px;
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    color: var(--text-2);
    font-size: 12.5px;
    line-height: 1.45;
  }
  .tnote :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--text-3);
  }
  .tnote.warn :global(svg) {
    color: var(--warn);
  }
  footer {
    display: grid;
    gap: 4px;
    font-size: 12px;
    color: var(--text-3);
  }
  footer ul {
    display: grid;
    gap: 3px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  footer li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
  }
  .link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--you);
    font-weight: 600;
    text-align: left;
  }
  .link:hover {
    text-decoration: underline;
  }
</style>
