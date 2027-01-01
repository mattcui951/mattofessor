<script lang="ts">
  import AugIcon from './AugIcon.svelte';
  import Img from './Img.svelte';
  import MatchReview from './MatchReview.svelte';
  import ScoreBadge from './ScoreBadge.svelte';
  import { api } from '../lib/api';
  import { cached, FOREVER } from '../lib/cache';
  import { champIcon, champName, itemIcon, itemName, runeIcon, spellIcon } from '../lib/dd.svelte';
  import { ago, compact, dec, duration, kdaRatio, num, queueName } from '../lib/format';
  import { t } from '../lib/i18n.svelte';
  import { augment, loadAugments } from '../lib/meta.svelte';
  import { canReviewMatch } from '../lib/review';
  import { app, errorText, updateSettings } from '../lib/state.svelte';
  import type { FullGame, GameRow, MyScore, PlayerScore } from '../lib/types';

  let { g, puuid, own, perf, onprofile }: { g: GameRow; puuid: string; own: boolean; perf?: MyScore; onprofile: (puuid: string) => void } = $props();
  let open = $state(false);
  let reviewing = $state(false);
  let reviewed = $state(false);
  const canReview = $derived(canReviewMatch(g, own));
  /** The row can stop being the player's own (another account signs in): then the scoreboard shows. */
  const showReview = $derived(reviewing && canReview);
  let full = $state<FullGame | null>(null);
  let error = $state<string | null>(null);
  let scores = $state<PlayerScore[]>([]);
  let ranked = $state(false);

  const arena = $derived(g.placement > 0);
  const result = $derived(g.remake ? t('common.remake') : arena ? t('common.place', g.placement) : g.win ? t('common.victory') : t('common.defeat'));
  const tone = $derived(g.remake ? 'remake' : g.win ? 'win' : 'loss');

  // Hextech ARAM and Arena: the augments picked, in pick order.
  $effect(() => {
    if (g.augments.length) loadAugments();
  });

  async function toggle(review = false) {
    open = !open || showReview !== review;
    reviewing = review;
    if (review) reviewed = true;
    if (open && !full) {
      error = null;
      try {
        full = await cached(`game:${g.gameId}`, FOREVER, () => api.game(g.gameId));
        scores = await cached(`scores:${g.gameId}`, FOREVER, () => api.gameScores(g.gameId)).catch(() => []);
      } catch (e) {
        error = errorText(e);
      }
    }
  }

  type P = { pid: number; puuid: string; name: string; tag: string; champ: number; k: number; d: number; a: number; dmg: number; taken: number; mit: number; heal: number; cs: number; gold: number; items: number[]; spells: number[]; augs: number[]; win: boolean; team: number; sub: number };
  const players = $derived.by((): P[] => {
    if (!full) return [];
    return full.participants.map((p) => {
      const id = full!.participantIdentities.find((x) => x.participantId === p.participantId)?.player;
      const s = p.stats;
      const n = (k: string) => Number(s[k] ?? 0);
      return {
        pid: p.participantId,
        puuid: id?.puuid ?? '',
        name: id?.gameName ?? '',
        tag: id?.tagLine ?? '',
        champ: p.championId,
        k: n('kills'),
        d: n('deaths'),
        a: n('assists'),
        dmg: n('totalDamageDealtToChampions'),
        taken: n('totalDamageTaken'),
        mit: n('damageSelfMitigated'),
        heal: n('totalHeal'),
        cs: n('totalMinionsKilled') + n('neutralMinionsKilled'),
        gold: n('goldEarned'),
        items: [0, 1, 2, 3, 4, 5, 6].map((i) => n(`item${i}`)),
        spells: [p.spell1Id, p.spell2Id],
        augs: [1, 2, 3, 4, 5, 6].map((i) => n(`playerAugment${i}`)).filter((a) => a > 0),
        win: Boolean(s.win),
        team: p.teamId,
        sub: n('playerSubteamId'),
      };
    });
  });
  const scoreOf = (pid: number) => scores.find((s) => s.participantId === pid);
  const groups = $derived.by(() => {
    if (ranked && scores.length) {
      return [[...players].sort((a, b) => (scoreOf(a.pid)?.place ?? 99) - (scoreOf(b.pid)?.place ?? 99))];
    }
    const key = (p: P) => (arena ? p.sub : p.team);
    const ids = [...new Set(players.map(key))].sort((a, b) => a - b);
    return ids.map((id) => players.filter((p) => key(p) === id));
  });
  // Each bar is measured against the highest value of its kind in this game.
  const top = (of: (p: P) => number) => Math.max(1, ...players.map(of));
  const max = $derived({ dmg: top((p) => p.dmg), taken: top((p) => p.taken), mit: top((p) => p.mit), heal: top((p) => p.heal) });
  // Remembered across games and restarts: items and gold, or the damage and healing numbers.
  const combat = $derived(app.settings?.matchView === 'combat');
  const exact = num;
  const withAugs = $derived(players.some((p) => p.augs.length > 0));
</script>

{#snippet bar(v: number, most: number, kind: string)}
  <span class="dmg {kind}" title={exact(v)}><i style="width:{(v / most) * 100}%"></i><span class="num">{combat ? exact(v) : compact(v)}</span></span>
{/snippet}

<div class="match {tone}" class:open class:own>
  <div class="summary">
    <div class="line-wrap">
      <button class="line" onclick={() => toggle()} aria-expanded={open && !showReview}>
        <i class="bar"></i>
        <div class="res" title={`${result} · ${ago(g.created)} · ${duration(g.duration)}\n${queueName(g.queueId)}`}>
          <b>{result}</b>
          <span class="queue">{queueName(g.queueId)}</span>
          <span class="when">{ago(g.created)} · {duration(g.duration)}</span>
        </div>
        <div class="loadout">
          <Img src={champIcon(g.championId)} size={44} alt={champName(g.championId)} title={champName(g.championId)} />
          <div class="ss">
            <Img src={spellIcon(g.spells[0])} size={21} />
            <Img src={spellIcon(g.spells[1])} size={21} />
          </div>
          {#if g.augments.length}
            <div class="augs">
              {#each g.augments as a, i (i)}<AugIcon id={a} size={19} />{/each}
            </div>
          {:else if g.perks[0] > 0}
            <div class="runes">
              <span class="key"><Img src={runeIcon(g.perks[0])} size={34} round /></span>
              <Img src={runeIcon(g.perkSub)} size={21} round />
            </div>
          {/if}
        </div>
        <div class="kda">
          <div class="num big"><span class="k">{g.kills}</span> / <span class="d">{g.deaths}</span> / <span class="a">{g.assists}</span></div>
          <span class="num">{kdaRatio(g.kills, g.deaths, g.assists)} {t('profile.kda')}</span>
        </div>
        <div class="perf">
          {#if perf}<ScoreBadge score={perf.score} badge={perf.badge} place={perf.place} players={perf.players} />{/if}
        </div>
        <div class="stats">
          <span class="num">{t('match.cs', g.cs)} <em>({dec(g.cs / Math.max(1, g.duration / 60))})</em></span>
          <span class="num">{compact(g.damage)} {t('match.dmg')}</span>
        </div>
        <div class="items">
          {#each g.items as it, i (i)}<Img src={itemIcon(it)} size={26} title={itemName(it)} />{/each}
        </div>
      </button>
    </div>
    {#if canReview}
      <button class="review-btn" onclick={() => toggle(true)} aria-expanded={open && showReview} title={t('review.open')} aria-label={t('review.open')}>
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
          <path d="M2 2v12h12M4 10l3-4 3 2 4-6" />
        </svg>
        <span>{t('review.open')}</span>
      </button>
    {/if}
  </div>

  {#if reviewed && full && canReview}
    <div hidden={!open || !showReview}>
      <div class="detail">
        {#key puuid}
          <MatchReview game={full} {puuid} />
        {/key}
      </div>
    </div>
  {/if}
  {#if open && (!showReview || !full)}
    <div class="detail">
      {#if error}
        <p class="err">{t('match.loadFailed')} <span>{error}</span></p>
      {:else if !full}
        <p class="dim">{t('common.loading')}</p>
      {:else}
        {#if g.augments.length}
          <div class="picked">
            <span class="lbl">{t('match.augments')}</span>
            {#each g.augments as a, i (i)}
              <span class="chip"><AugIcon id={a} size={18} /><span>{augment(a)?.name ?? `#${a}`}</span></span>
            {/each}
          </div>
        {/if}
        <div class="views">
          <div class="view" role="tablist" aria-label={t('match.view.label')}>
            <button role="tab" aria-selected={!combat} class:on={!combat} onclick={() => updateSettings({ matchView: 'overview' })}>{t('match.view.overview')}</button>
            <button role="tab" aria-selected={combat} class:on={combat} onclick={() => updateSettings({ matchView: 'combat' })}>{t('match.view.combat')}</button>
          </div>
          {#if scores.length}
            <div class="view" role="tablist">
              <button role="tab" aria-selected={!ranked} class:on={!ranked} onclick={() => (ranked = false)}>{t('score.byTeam')}</button>
              <button role="tab" aria-selected={ranked} class:on={ranked} onclick={() => (ranked = true)}>{t('score.byRank')}</button>
            </div>
          {/if}
        </div>
        {#each groups as team, ti (ti)}
          <div class="tm">
            <div class="pl head" class:combat class:with-augs={withAugs && !combat}>
              <span class="tm-h" class:win={!ranked && team[0]?.win} class:neutral={ranked}>
                {#if ranked}{t('score.ranking')}{:else if arena}{t('common.place', ti + 1)}{:else}{team[0]?.team === 100 ? t('match.team.blue') : t('match.team.red')} · {team[0]?.win ? t('common.victory') : t('common.defeat')}{/if}
              </span>
              <span class="h end">{scores.length ? t('score.column') : ''}</span>
              <span class="h">{t('profile.kda')}</span>
              <span class="h dealt" title={t('match.dmg.hint')}>{t('match.dmg')}</span>
              {#if combat}
                <span class="h" title={t('match.taken.hint')}>{t('match.taken')}</span>
                <span class="h" title={t('match.mitigated.hint')}>{t('match.mitigated')}</span>
                <span class="h" title={t('match.heal.hint')}>{t('match.heal')}</span>
              {:else}
                <span class="h cs">{t('match.col.cs')}</span>
                <span class="h gold">{t('match.gold')}</span>
                {#if withAugs}<span class="h wide">{t('match.augments')}</span>{/if}
                <span class="h wide">{t('match.col.items')}</span>
              {/if}
            </div>
            {#each team as p (p.puuid + p.champ)}
              <div class="pl" class:self={p.puuid === puuid} class:won={ranked && p.win} class:lost={ranked && !p.win} class:combat class:with-augs={withAugs && !combat}>
                <Img src={champIcon(p.champ)} size={28} title={champName(p.champ)} />
                <div class="ss2"><Img src={spellIcon(p.spells[0])} size={13} /><Img src={spellIcon(p.spells[1])} size={13} /></div>
                <button class="pname" onclick={() => p.puuid && onprofile(p.puuid)} title={t('row.openProfile')}>{p.name}<span>#{p.tag}</span></button>
                <span class="sc">{#if scoreOf(p.pid)}{@const s = scoreOf(p.pid)!}<ScoreBadge size="sm" score={s.score} badge={s.badge} place={s.place} players={scores.length} />{/if}</span>
                <span class="num">{p.k}/{p.d}/{p.a}</span>
                {@render bar(p.dmg, max.dmg, 'dealt')}
                {#if combat}
                  {@render bar(p.taken, max.taken, 'taken')}
                  {@render bar(p.mit, max.mit, 'mit')}
                  {@render bar(p.heal, max.heal, 'heal')}
                {:else}
                  <span class="num dim cs">{p.cs}</span>
                  <span class="num dim gold">{compact(p.gold)}</span>
                  {#if withAugs}<span class="pa">{#each p.augs as a, i (i)}<AugIcon id={a} size={16} />{/each}</span>{/if}
                  <span class="its">{#each p.items as it, i (i)}<Img src={itemIcon(it)} size={20} title={itemName(it)} />{/each}</span>
                {/if}
              </div>
            {/each}
          </div>
        {/each}
      {/if}
    </div>
  {/if}
</div>

<style>
  .match {
    container-type: inline-size;
    /* 12px times the text factor, so the em limits below follow the text. */
    font-size: calc(12px * var(--mt, 1));
    background: var(--panel);
    border: 1px solid var(--seam);
    border-radius: var(--r-md);
    overflow: hidden;
    /* The champion, the spells and three augments (or the two runes, which are narrower). */
    --loadout: calc(var(--h-champ, 44px) + var(--h-spell, 21px) + 3 * var(--h-aug, 19px) + 19px); /* 2px for the last augment's ring */
    --items: calc(7 * var(--h-item, 26px) + 18px);
    --res: calc(120px * var(--mt, 1));
    /* A very wide window: the card stops where the gaps between the columns reach --h-maxgap (32px is
       the row's padding and the card's border), never so early that CS and damage would go.
       Without a density (no wrapper) there is no limit. */
    max-width: calc(var(--review-space, 0px) + max(
      78.5em,
      calc(var(--res) + (110px + 82px + 120px) * var(--mt, 1) + var(--loadout) + var(--items) + 5 * var(--h-maxgap, 100000px) + 32px)
    ));
  }
  :global([data-density='compact']) .match {
    --res: calc(190px * var(--mt, 1));
  }
  /* Columns are fixed (they line up from row to row); the free width goes evenly between them. */
  .line {
    position: relative;
    width: 100%;
    display: grid;
    grid-template-columns: var(--res) var(--loadout) calc(110px * var(--mt, 1)) calc(82px * var(--mt, 1)) calc(120px * var(--mt, 1)) minmax(0, var(--items));
    justify-content: space-between;
    align-items: center;
    column-gap: 14px;
    padding: var(--h-pad, 8px) 12px var(--h-pad, 8px) 18px;
    font-size: max(var(--mt-min, 0px), calc(13.5px * var(--mt, 1)));
    text-align: left;
    color: var(--text);
  }
  /* The player's own history keeps the button's place in every row, also where a game has no review,
     so the columns stay aligned in a mixed list and under every queue filter. */
  .own {
    --review-space: 9em;
  }
  .summary {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--review-space, 0px);
    align-items: center;
  }
  .line-wrap {
    container-type: inline-size; /* the row wraps by the width left beside the button */
  }
  .review-btn {
    margin-right: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 0.45em 0.25em;
    font-size: 1em;
    font-weight: 600;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--you) 9%, transparent);
    color: var(--you);
    border: 1px solid color-mix(in oklab, var(--you) 32%, transparent);
  }
  .review-btn:hover, .review-btn[aria-expanded="true"] {
    background: var(--you);
    color: var(--you-ink);
  }
  /* Only the icon until the card has room for the name as well as the CS / damage column. */
  @container (max-width: 87em) {
    .summary {
      grid-template-columns: minmax(0, 1fr) min(3.5em, var(--review-space, 0px));
    }
    .review-btn span {
      display: none;
    }
  }
  .line:hover {
    background: var(--panel-2);
  }
  .bar {
    position: absolute;
    inset: 0 auto 0 0;
    width: 4px;
    background: var(--death);
  }
  .win .bar {
    background: var(--win);
  }
  .remake .bar {
    background: var(--text-3);
  }
  .res {
    display: grid;
    gap: 1px;
    font-size: max(var(--mt-min, 0px), calc(12px * var(--mt, 1)));
    color: var(--text-3);
    white-space: nowrap;
    min-width: 0;
  }
  /* One line each (a long queue name ends in an ellipsis); the full text is in the title. */
  .res > * {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Compact: the result and the time share the first line. */
  :global([data-density='compact']) .res {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: 6px;
  }
  :global([data-density='compact']) .res .when {
    flex: 1;
    min-width: 0;
  }
  :global([data-density='compact']) .res .queue {
    order: 1;
    flex-basis: 100%;
  }
  .res b {
    font-family: var(--font-score);
    font-size: max(var(--mt-min, 0px), calc(14px * var(--mt, 1)));
    color: var(--death);
  }
  .win .res b {
    color: var(--win);
  }
  .remake .res b {
    color: var(--text-3);
  }
  .loadout {
    --game-icon-size: var(--h-champ, 44px);
    display: flex;
    gap: 3px;
    align-items: center;
  }
  .ss {
    --game-icon-size: var(--h-spell, 21px);
    display: grid;
    gap: 2px;
  }
  .runes {
    --game-icon-size: var(--h-spell, 21px);
    display: flex;
    align-items: center;
    gap: 3px;
    margin-left: 3px;
  }
  .key {
    display: flex;
    --game-icon-size: var(--h-key, 34px);
  }
  /* Up to six augments: two rows of three, as tall as the champion icon. */
  .augs {
    display: grid;
    --game-icon-size: var(--h-aug, 19px);
    grid-template-columns: repeat(3, var(--h-aug, 19px));
    grid-auto-rows: var(--h-aug, 19px);
    gap: 5px 4px;
    align-content: center;
    margin-left: 3px;
  }
  .picked {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
  }
  .picked .lbl {
    font-family: var(--font-score);
    font-size: max(var(--mt-min, 0px), calc(11.5px * var(--mt, 1)));
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-2);
    margin-right: 2px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: calc(26px * var(--mt, 1));
    padding: 0 9px 0 5px;
    background: var(--panel);
    border: 1px solid var(--seam);
    border-radius: var(--r-md);
    font-size: max(var(--mt-min, 0px), calc(12px * var(--mt, 1)));
    color: var(--text);
  }
  .kda {
    display: grid;
    font-size: max(var(--mt-min, 0px), calc(12px * var(--mt, 1)));
    color: var(--text-3);
    white-space: nowrap;
  }
  .big {
    font-size: max(var(--mt-min, 0px), calc(16px * var(--mt, 1)));
    color: var(--text);
  }
  .k {
    color: var(--you);
  }
  .d {
    color: var(--death);
  }
  .a {
    color: var(--assist);
  }
  .stats {
    display: grid;
    font-size: max(var(--mt-min, 0px), calc(12px * var(--mt, 1)));
    color: var(--text-2);
    white-space: nowrap;
  }
  .stats em {
    font-style: normal;
    color: var(--text-3);
  }
  /* Narrow windows: drop the CS / damage column and let items wrap. 78em = 936px at factor 1. */
  @container (max-width: 78em) {
    .line {
      grid-template-columns: var(--res) var(--loadout) calc(100px * var(--mt, 1)) calc(82px * var(--mt, 1)) minmax(0, var(--items));
      column-gap: 10px;
      padding-left: 14px;
    }
    .line {
      --res: calc(108px * var(--mt, 1));
    }
    :global([data-density='compact']) .line {
      --res: calc(190px * var(--mt, 1));
    }
    .stats {
      display: none;
    }
    .items {
      justify-content: flex-start;
    }
  }
  /* Narrower still (a small window at a large text size): the items go under the rest. */
  @container (max-width: 54em) {
    .line {
      /* Let a long queue name shrink before the score loses its column beside the review button. */
      grid-template-columns: minmax(0, var(--res)) var(--loadout) calc(100px * var(--mt, 1)) minmax(calc(82px * var(--mt, 1)), 1fr);
      row-gap: 6px;
    }
    .items {
      grid-column: 1 / -1;
    }
  }
  /* The result beside both lines, the items under the rest of the first one. */
  @container (40em < width <= 54em) {
    .res {
      grid-row: span 2;
    }
    .line .items {
      grid-column: 2 / -1;
      justify-content: flex-start;
    }
  }
  /* A small window at 200% with the largest text: two columns. */
  @container (max-width: 40em) {
    .line {
      grid-template-columns: var(--res) var(--loadout);
    }
  }
  .perf {
    display: flex;
    justify-content: flex-start;
  }
  .sc {
    display: flex;
    justify-content: flex-end;
  }
  .items {
    --game-icon-size: var(--h-item, 26px);
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    justify-content: flex-end;
  }
  .detail {
    border-top: 1px solid var(--seam);
    padding: 10px 12px 12px;
    font-size: max(var(--mt-min, 0px), calc(13.5px * var(--mt, 1)));
    display: grid;
    gap: 10px;
    background: var(--bg-sunk);
  }
  .tm {
    display: grid;
    gap: 2px;
  }
  .tm-h {
    grid-column: 1 / span 3;
    font-family: var(--font-score);
    font-size: max(var(--mt-min, 0px), calc(11.5px * var(--mt, 1)));
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--death);
  }
  /* The team's name and, on the same grid as the players below, what each column is. */
  .pl.head {
    align-items: baseline;
    padding-bottom: 3px;
  }
  .h {
    font-family: var(--font-score);
    font-size: max(var(--mt-min, 0px), calc(11.5px * var(--mt, 1)));
    font-weight: 600;
    color: var(--text-3);
    white-space: nowrap;
  }
  .h.end {
    text-align: right;
  }
  .h[title] {
    cursor: help;
  }
  .tm-h.neutral {
    color: var(--text-2);
  }
  .views {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .view {
    display: flex;
    gap: 2px;
    background: var(--panel);
    border: 1px solid var(--seam);
    border-radius: var(--r-md);
    padding: 2px;
  }
  .view button {
    height: calc(24px * var(--mt, 1));
    padding: 0 10px;
    border-radius: var(--r-sm);
    color: var(--text-2);
    font-size: max(var(--mt-min, 0px), calc(12px * var(--mt, 1)));
    font-weight: 600;
  }
  .view button.on {
    background: var(--panel-3);
    color: var(--you);
  }
  /* Ranking view: which side each player was on. */
  .pl.won {
    box-shadow: inset 3px 0 0 var(--win);
  }
  .pl.lost {
    box-shadow: inset 3px 0 0 var(--death);
  }
  .tm-h.win {
    color: var(--win);
  }
  .pl {
    --game-icon-size: var(--o-champ, 28px);
    --cols: var(--o-champ, 28px) var(--o-spell, 13px) minmax(0, 1.4fr) calc(76px * var(--mt, 1)) calc(70px * var(--mt, 1));
    --farm: calc(40px * var(--mt, 1)) calc(56px * var(--mt, 1)); /* gold: room for Russian's "24,0 тыс." */
    --its: calc(7 * var(--o-item, 20px) + 12px);
    display: grid;
    grid-template-columns: var(--cols) minmax(0, 1fr) var(--farm) var(--its);
    gap: 8px;
    align-items: center;
    font-size: max(var(--mt-min, 0px), calc(12.5px * var(--mt, 1)));
    padding: var(--o-pad, 2px) 4px;
    border-radius: var(--r-sm);
  }
  .pl.with-augs {
    grid-template-columns: var(--cols) minmax(0, 1fr) var(--farm) calc(6 * var(--o-aug, 16px) + 16px) var(--its);
  }
  /* Damage and healing: four bars in place of farm, gold and items. */
  .pl.combat {
    grid-template-columns: var(--cols) repeat(4, minmax(0, 1fr));
  }
  .pa {
    --game-icon-size: var(--o-aug, 16px);
    display: flex;
    gap: 3px;
  }
  .pl.self {
    background: color-mix(in oklab, var(--you) 10%, transparent);
  }
  .ss2 {
    --game-icon-size: var(--o-spell, 13px);
    display: grid;
    gap: 2px;
  }
  .pname {
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
  }
  .pname:hover {
    color: var(--you);
    text-decoration: underline;
  }
  .pname span {
    color: var(--text-3);
    font-size: max(var(--mt-min, 0px), calc(11px * var(--mt, 1)));
  }
  .dmg {
    position: relative;
    height: calc(16px * var(--mt, 1));
    background: var(--panel-2);
    border-radius: 2px;
    overflow: hidden;
  }
  .dmg i {
    position: absolute;
    inset: 0 auto 0 0;
    background: color-mix(in oklab, var(--death) 45%, transparent);
  }
  .dmg.taken i {
    background: color-mix(in oklab, var(--warn) 45%, transparent);
  }
  .dmg.mit i {
    background: color-mix(in oklab, var(--you) 38%, transparent);
  }
  .dmg.heal i {
    background: color-mix(in oklab, var(--win) 38%, transparent);
  }
  .dmg span {
    position: relative;
    padding-left: 5px;
    font-size: max(var(--mt-min, 0px), calc(11px * var(--mt, 1)));
    line-height: calc(16px * var(--mt, 1));
  }
  .its {
    --game-icon-size: var(--o-item, 20px);
    display: flex;
    gap: 2px;
  }
  .dim {
    color: var(--text-3);
  }
  .err {
    color: var(--death);
  }
  .err span {
    color: var(--text-3);
    font-size: max(var(--mt-min, 0px), calc(12px * var(--mt, 1)));
  }
  /* Narrow, overview: augments and items take a second line under each player (71.67em = 860px).
     Without augments the items fit beside the rest down to 58.33em. */
  @container (max-width: 71.6667em) {
    .pl.with-augs {
      grid-template-columns: var(--cols) minmax(0, 1fr) var(--farm);
      row-gap: 3px;
    }
    .pl.with-augs:not(.head) {
      padding-block: max(4px, var(--o-pad, 2px));
    }
    .pa {
      grid-column: 3 / span 3;
    }
    .with-augs .its {
      grid-column: 6 / span 3;
      justify-content: flex-end;
    }
    .with-augs .h.wide {
      display: none;
    }
  }
  @container (max-width: 58.3333em) {
    .pa {
      grid-column: 3 / span 2;
    }
    .with-augs .its {
      grid-column: 5 / -1;
    }
    .pl:not(.with-augs, .combat) {
      grid-template-columns: var(--cols) minmax(0, 1fr) var(--farm);
      row-gap: 3px;
    }
    .pl:not(.with-augs, .combat, .head) {
      padding-block: max(4px, var(--o-pad, 2px));
    }
    .pl:not(.with-augs) .its {
      grid-column: 3 / -1;
    }
    .h.wide {
      display: none;
    }
  }
  /* Narrower, damage and healing: the four bars (and their names) take the second line. */
  @container (max-width: 50em) {
    .pl.combat {
      grid-template-columns: var(--o-champ, 28px) var(--o-spell, 13px) repeat(4, minmax(0, 1fr));
    }
    .pl.combat:not(.head) {
      padding-block: max(4px, var(--o-pad, 2px));
    }
    .combat .pname {
      grid-column: 3 / span 2;
    }
    .combat .tm-h {
      grid-column: 1 / span 4;
    }
    .combat .dealt {
      grid-column: 3;
    }
  }
  /* Narrowest (a small window at a large text size): no farm or gold, items under the augments. */
  @container (max-width: 40em) {
    .pl:not(.combat) {
      grid-template-columns: var(--cols) minmax(0, 1fr);
    }
    .cs,
    .gold {
      display: none;
    }
    .pl:not(.combat) .pa,
    .pl:not(.combat) .its {
      grid-column: 3 / -1;
      justify-content: flex-start;
    }
  }
</style>
