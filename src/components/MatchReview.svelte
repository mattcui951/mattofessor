<script lang="ts">
  import { onMount } from 'svelte';
  import Img from './Img.svelte';
  import ReviewGold from './ReviewGold.svelte';
  import { api } from '../lib/api';
  import { cached, FOREVER, forget } from '../lib/cache';
  import { champIcon, champName, dd, itemIcon, itemName } from '../lib/dd.svelte';
  import { dec } from '../lib/format';
  import { t } from '../lib/i18n.svelte';
  import { errorText } from '../lib/state.svelte';
  import { analyze, clock, finalItemIds, runeNames, type Timeline } from '../lib/review';
  import type { FullGame } from '../lib/types';

  let { game, puuid }: { game: FullGame; puuid: string } = $props();
  let timeline = $state.raw<Timeline | null>(null);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let opponent = $state<number>();
  let index = $state(0);
  let panel = $state<HTMLElement>();
  const review = $derived(analyze(game, puuid, timeline, opponent));
  const runes = $derived(review && runeNames(review.me, dd.data));
  const mix = $derived(review?.damageTakenPct);
  const death = $derived(review?.deaths[index]);
  const percent = (n: number | null) => n === null ? '—' : dec(n) + '%';

  async function load(retry = false) {
    loading = true;
    error = null;
    const key = `timeline:${game.gameId}`;
    if (retry) {
      forget(key);
      // The retry button goes away while loading: keep the keyboard focus in the panel.
      panel?.focus({ preventScroll: true });
    }
    try {
      timeline = await cached(key, FOREVER, () => api.gameTimeline(game.gameId));
      index = 0;
    } catch (e) {
      // Keep any partial data and the final scoreboard available.
      error = errorText(e);
    } finally {
      loading = false;
    }
  }

  onMount(() => void load());
</script>

{#if !review || !runes}
  <p>{t('match.loadFailed')}</p>
{:else}
  <section class="review" tabindex="-1" bind:this={panel} aria-label={t('review.open')}>
    <div class="stats">
      <div class="who">
        <Img src={champIcon(review.me.championId)} size={34} />
        <div>
          <h3>{champName(review.me.championId)}</h3>
        </div>
      </div>
      <div>{t('profile.kda')}<strong class="num">{review.stats.kills} / {review.stats.deaths} / {review.stats.assists}</strong></div>
      <div>{t('match.csm', '').trim()}<strong class="num">{dec(review.stats.csPerMin)}</strong></div>
      <div>{t('review.kp')}<strong class="num">{percent(review.stats.killParticipationPct)}</strong></div>
      <div>{t('review.damage')}<strong class="num">{percent(review.stats.damageSharePct)}</strong></div>
    </div>
    {#if loading}
      <p role="status">{t('common.loading')}</p>
    {:else if review.partial}
      <div class="notice">
        {error ?? t('review.partial')}
        <button class="btn" onclick={() => load(true)}>{t('common.retry')}</button>
      </div>
    {/if}
    {#if timeline}
      <div class="split" class:single={review.samples.length < 2}>
        {#if review.samples.length >= 2}
          <ReviewGold {review} selected={death?.timestamp} compare={(id) => opponent = id} />
        {/if}
        <div class="moments">
          <h3>{t('review.deaths')} <span class="num">{review.deaths.length} / {review.stats.deaths}</span></h3>
          {#if death}
            <div class="times">
              {#each review.deaths as d, i}
                <button class="num" aria-pressed={index === i} onclick={() => index = i}>{clock(d.timestamp)}</button>
              {/each}
            </div>
            <div class="killer">
              {#if death.killer}
                <Img src={champIcon(death.killer)} size={22} />
                <b>{t('review.killer', champName(death.killer))}</b>
              {:else}
                {t(death.uncredited ? 'review.execute' : 'review.killerUnknown')}
              {/if}
              {#if death.assists.length}
                <span>{t('review.assists', death.assists.map(champName).join(' · '))}</span>
              {/if}
            </div>
            {#if death.alliesDeadInPrior15s}
              <p>{t('review.allies', death.alliesDeadInPrior15s)}</p>
            {/if}
            {#if death.objective}
              <p>{t(death.objective.monsterType === 'DRAGON' ? 'review.dragon' : 'review.baron', clock(death.objective.timestamp))}</p>
            {/if}
            <p class="tip">{t(death.objective ? 'review.tipObjective' : death.alliesDeadInPrior15s ? 'review.tipAllies' : death.assists.length ? 'review.tipGroup' : 'review.tipSolo')}</p>
          {:else if !review.stats.deaths}
            <p class="good">{t('review.clean')}</p>
          {/if}
          {#if review.solo.length}
            <p class="good">{t('review.solo', clock(review.solo[0].timestamp), champName(review.solo[0].champion))}</p>
          {/if}
        </div>
      </div>
    {/if}
    {#if !loading}
      <div class="focus">
        <h3>{t('review.drill')}</h3>
        <p>
          {#if review.frequent}
            {t('review.track', champName(review.frequent[0]), review.frequent[1], review.stats.deaths)}
          {:else if review.stats.deaths}
            {t('review.drillDeaths')}
          {:else}
            {t('review.drillClean')}
          {/if}
        </p>
      </div>
    {/if}
    <div class="setup">
      <div class="lineups">
        <div class="team">
          <b>{t('live.yourTeam')}</b>
          {#each review.allies as p}
            <Img src={champIcon(p.championId)} size={24} title={champName(p.championId)} alt={champName(p.championId)} />
          {/each}
        </div>
        <div class="team enemy">
          <b>{t('live.enemyTeam')}</b>
          {#each review.enemies as p}
            <Img src={champIcon(p.championId)} size={24} title={champName(p.championId)} alt={champName(p.championId)} />
          {/each}
        </div>
        {#if mix}
          <span class="num">{t('review.takenMix', percent(mix.physical), percent(mix.magic), percent(mix.trueDamage))}</span>
        {/if}
      </div>
      <div class="choices">
        <b>{t('builds.runes')}</b>
        {#if runes.primaryRunes.length || runes.secondaryRunes.length || runes.shards.length}
          {#if runes.primaryRunes.length}
            <span><strong>{runes.primary ?? ''}</strong> {runes.primaryRunes.join(' · ')}</span>
          {/if}
          {#if runes.secondaryRunes.length}
            <span><strong>{runes.secondary ?? ''}</strong> {runes.secondaryRunes.join(' · ')}</span>
          {/if}
          {#if runes.shards.length}<span>{runes.shards.join(' · ')}</span>{/if}
        {:else}
          <span>—</span>
        {/if}
      </div>
      <div class="choices">
        <b>{t('review.finalItems')}</b>
        {#each finalItemIds(review.me) as id}
          <span class="gear"><Img src={itemIcon(id)} size={20} />{itemName(id) || `#${id}`}</span>
        {:else}
          <span>—</span>
        {/each}
      </div>
    </div>
  </section>
{/if}

<style>
  .review {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: calc(var(--h-gap, 6px) + 6px);
    padding: 4px;
    color: var(--text-2);
    font-size: calc(12.5px * var(--mt, 1));
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  h3, b, strong { color: var(--text); }
  h3 { font-size: calc(14px * var(--mt, 1)); }
  .stats, .who, .times, .killer, .notice {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .stats, .times, .killer, .notice { flex-wrap: wrap; }
  .stats, .notice { justify-content: space-between; }
  .stats { padding-inline: 4px; font-size: calc(12px * var(--mt, 1)); gap: 10px 18px; }
  .stats strong { display: block; font-size: calc(17px * var(--mt, 1)); }
  .focus h3 { color: var(--you); }
  .split, .setup {
    padding: calc(var(--h-pad, 8px) + 6px);
    border: 1px solid var(--seam);
    border-radius: var(--r-md);
    background: var(--panel);
  }
  .split { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 20px; align-items: start; }
  .single { grid-template-columns: minmax(0, 1fr); }
  .moments { display: grid; gap: 8px; }
  .moments h3 span { color: var(--death); margin-left: 6px; }
  .times { gap: 5px; }
  .times button {
    padding: 3px 7px;
    background: var(--panel-2);
    border: 1px solid var(--seam);
    border-radius: var(--r-sm);
  }
  .times button:hover, .times button[aria-pressed="true"] {
    color: var(--death);
    background: color-mix(in oklab, var(--death) 12%, transparent);
    border-color: var(--death);
  }
  .tip { color: var(--text); }
  .good { color: var(--win); }
  .focus {
    display: grid;
    gap: 4px;
    border-left: 3px solid var(--you);
    padding: 9px 12px;
    background: color-mix(in oklab, var(--you) 6%, transparent);
    color: var(--text);
  }
  .setup {
    display: grid;
    gap: 9px;
  }
  .lineups, .team, .choices, .gear { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }
  .lineups { gap: 8px 20px; }
  .team b { color: var(--you); margin-right: 3px; }
  .enemy b { color: var(--death); }
  .choices { gap: 5px 14px; }
  .choices strong { color: var(--you); margin-right: 3px; }
  .gear { flex-wrap: nowrap; min-width: 0; }
  @container (max-width: 58.3333em) {
    .split { grid-template-columns: minmax(0, 1fr); }
  }
</style>
