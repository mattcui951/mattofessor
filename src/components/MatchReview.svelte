<script lang="ts">
  import { onMount } from 'svelte';
  import CoachGold from './CoachGold.svelte';
  import Img from './Img.svelte';
  import { api } from '../lib/api';
  import { cached, FOREVER, forget } from '../lib/cache';
  import { analyze, clock, coachFacts, finalItemIds, type Provider, type Timeline, type Turn } from '../lib/coach';
  import { champIcon, champName, dd, itemIcon } from '../lib/dd.svelte';
  import { dec } from '../lib/format';
  import { i18n, t } from '../lib/i18n.svelte';
  import type { FullGame } from '../lib/types';

  let { game, puuid }: { game: FullGame; puuid: string } = $props();
  let timeline = $state.raw<Timeline | null>(null);
  let loading = $state(true);
  let opponent = $state<number>();
  let index = $state(0);
  const review = $derived(analyze(game, puuid, timeline, opponent));
  const facts = $derived(review && coachFacts(review, dd.data, index));
  const runes = $derived(facts?.runes);
  const mix = $derived(facts?.damageTakenPct);
  const death = $derived(review?.deaths[index]);
  const percent = (n: number | null) => n === null ? '—' : dec(n) + '%';

  async function load(retry = false) {
    loading = true;
    const key = `timeline:${game.gameId}`;
    if (retry) forget(key);
    try {
      timeline = await cached(key, FOREVER, () => api.gameTimeline(game.gameId));
      index = 0;
    } catch {
      // Keep any partial data and the final scoreboard available.
    } finally {
      loading = false;
    }
  }

  let provider = $state<Provider | null>(null);
  let busy = $state(false);
  let question = $state('');
  let turns = $state.raw<Turn[]>([]);
  let error = $state('');
  onMount(() => {
    void load();
    api.coachProvider().then((v) => provider = v).catch(() => provider = null);
  });

  async function ask() {
    const q = question.trim();
    if (!provider || !facts || busy || loading || (turns.length && !q)) return;
    busy = true;
    error = '';
    try {
      const answer = await api.coachReview(provider, i18n.lang, facts, turns.slice(-3), q);
      turns = [...turns, { question: q, answer }];
      question = '';
    } catch (e) {
      error = e === 'incomplete' ? 'incomplete' : /^\d{3}$/.test(String(e)) ? String(e) : '—';
    } finally {
      busy = false;
    }
  }
</script>

{#if !review || !facts}
  <p>{t('match.loadFailed')}</p>
{:else}
  <section class="coach" aria-label={t('coach.open')}>
    <div class="stats">
      <div class="who">
        <Img src={champIcon(review.me.championId)} size={34} />
        <div>
          <h3>{champName(review.me.championId)}</h3>
          <span>{t('coach.local')}</span>
        </div>
      </div>
      <div>{t('profile.kda')}<strong class="num">{review.stats.kills} / {review.stats.deaths} / {review.stats.assists}</strong></div>
      <div>{t('match.csm', '').trim()}<strong class="num">{dec(review.stats.csPerMin)}</strong></div>
      <div>{t('coach.kp')}<strong class="num">{percent(review.stats.killParticipationPct)}</strong></div>
      <div>{t('coach.damage')}<strong class="num">{percent(review.stats.damageSharePct)}</strong></div>
    </div>
    {#if loading}
      <p role="status">{t('common.loading')}</p>
    {:else if review.partial}
      <div class="notice">
        {t('coach.partial')}
        <button class="btn" onclick={() => load(true)} disabled={busy}>{t('common.retry')}</button>
      </div>
    {/if}
    {#if timeline}
      <div class="split" class:single={review.samples.length < 2}>
        {#if review.samples.length >= 2}
          <CoachGold {review} selected={death?.timestamp} compare={(id) => opponent = id} />
        {/if}
        <div class="moments">
          <h3>{t('coach.deaths')} <span class="num">{review.deaths.length} / {review.stats.deaths}</span></h3>
          {#if death}
            <div class="times">
              {#each review.deaths as d, i}
                <button class="num" aria-pressed={index === i} onclick={() => index = i}>{clock(d.timestamp)}</button>
              {/each}
            </div>
            <div class="killer">
              {#if death.killer}
                <Img src={champIcon(death.killer)} size={22} />
                <b>{t('coach.killer', champName(death.killer))}</b>
              {:else}
                {t('coach.execute')}
              {/if}
              {#if death.assists.length}
                <span>{t('coach.assists', death.assists.map(champName).join(' · '))}</span>
              {/if}
            </div>
            {#if death.alliesDeadInPrior15s}
              <p>{t('coach.allies', death.alliesDeadInPrior15s)}</p>
            {/if}
            {#if death.objective}
              <p>{t(death.objective.monsterType === 'DRAGON' ? 'coach.dragon' : 'coach.baron', clock(death.objective.timestamp))}</p>
            {/if}
            <p class="tip">{t(death.objective ? 'coach.tipObjective' : death.alliesDeadInPrior15s ? 'coach.tipAllies' : death.assists.length ? 'coach.tipGroup' : 'coach.tipSolo')}</p>
          {:else if !review.stats.deaths}
            <p class="good">{t('coach.clean')}</p>
          {/if}
          {#if review.solo.length}
            <p class="good">{t('coach.solo', clock(review.solo[0].timestamp), champName(review.solo[0].champion))}</p>
          {/if}
        </div>
      </div>
    {/if}
    {#if !loading}
      <div class="focus">
        <h3>{t('coach.drill')}</h3>
        <p>
          {#if review.frequent}
            {t('coach.track', champName(review.frequent[0]), review.frequent[1], review.stats.deaths)}
          {:else if review.stats.deaths}
            {t('coach.drillDeaths')}
          {:else}
            {t('coach.drillClean')}
          {/if}
        </p>
      </div>
    {/if}
    <div class="model">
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
            <span class="num">{t('coach.takenMix', percent(mix.physical), percent(mix.magic), percent(mix.trueDamage))}</span>
          {/if}
        </div>
        <div class="choices">
          <b>{t('builds.runes')}</b>
          {#if runes && (runes.keystone || runes.primaryRunes.length || runes.secondaryRunes.length || runes.shards.length)}
            {#if runes.primary || runes.keystone || runes.primaryRunes.length}
              <span><strong>{runes.primary ?? ''}</strong> {[runes.keystone, ...runes.primaryRunes].filter(Boolean).join(' · ')}</span>
            {/if}
            {#if runes.secondary || runes.secondaryRunes.length}
              <span><strong>{runes.secondary ?? ''}</strong> {runes.secondaryRunes.join(' · ')}</span>
            {/if}
            {#if runes.shards.length}<span>{runes.shards.join(' · ')}</span>{/if}
          {:else}
            <span>—</span>
          {/if}
        </div>
        <div class="choices">
          <b>{t('coach.finalItems')}</b>
          {#each finalItemIds(review.me) as id, i}
            <span class="gear"><Img src={itemIcon(id)} size={20} />{facts.finalItems[i]}</span>
          {:else}
            <span>—</span>
          {/each}
        </div>
      </div>
      {#if provider}
        <div class="action">
          <div>
            <h3>{provider === 'ollama' ? 'Ollama' : 'OpenAI'} · {t('coach.scope')}</h3>
            <p>{t(provider === 'ollama' ? 'coach.ollama' : 'coach.cloud')}</p>
          </div>
          {#if !turns.length}
            <button class="btn primary" disabled={busy || loading} onclick={ask}>{t(busy ? 'common.loading' : 'coach.generate')}</button>
          {/if}
        </div>
        <div aria-live="polite">
          {#each turns as turn}
            {#if turn.question}<p class="question">{turn.question}</p>{/if}
            {#if typeof turn.answer === 'string'}
              <p class="answer">{turn.answer}</p>
            {:else}
              <div class="answer report">
                <div><h3>{t('coach.composition')}</h3><p>{turn.answer.composition}</p></div>
                <div><h3>{t('coach.runeAdvice')}</h3><p>{turn.answer.runes}</p></div>
                <div><h3>{t('coach.itemAdvice')}</h3><p>{turn.answer.items}</p></div>
                <div><h3>{t('coach.drill')}</h3><p>{turn.answer.practice}</p></div>
              </div>
            {/if}
          {/each}
        </div>
        {#if turns.length}
          <form onsubmit={(e) => { e.preventDefault(); void ask(); }}>
            <input aria-label={t('coach.follow')} placeholder={t('coach.follow')} maxlength="500" bind:value={question} disabled={busy} />
            <button class="btn primary" disabled={busy || !question.trim() || loading}>{t(busy ? 'common.loading' : 'coach.ask')}</button>
          </form>
        {/if}
        {#if error}<p class="err" role="alert">{error === 'incomplete' ? t('coach.incomplete') : t('coach.failed') + ' ' + error}</p>{/if}
      {:else}
        <p>{t('coach.configure', 'MATTOFESSOR_OLLAMA_MODEL', 'OPENAI_API_KEY')}</p>
      {/if}
    </div>
  </section>
{/if}

<style>
  .coach {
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
  .stats, .who, .times, .killer, .notice, .action, form {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .stats, .times, .killer, .notice, .action { flex-wrap: wrap; }
  .stats, .notice, .action { justify-content: space-between; }
  .stats { padding-inline: 4px; font-size: calc(12px * var(--mt, 1)); gap: 10px 18px; }
  .stats strong { display: block; font-size: calc(17px * var(--mt, 1)); }
  .who span, .focus h3, .question { color: var(--you); }
  .split, .model {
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
    padding-bottom: 12px;
    margin-bottom: 12px;
    border-bottom: 1px solid var(--seam);
  }
  .lineups, .team, .choices, .gear { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }
  .lineups { gap: 8px 20px; }
  .team b { color: var(--you); margin-right: 3px; }
  .enemy b { color: var(--death); }
  .choices { gap: 5px 14px; }
  .choices strong { color: var(--you); margin-right: 3px; }
  .gear { flex-wrap: nowrap; min-width: 0; }
  .action > div { flex: 1 1 270px; }
  .model p { user-select: text; }
  .question, .answer, form, .err { margin-top: 10px; }
  .answer { white-space: pre-wrap; font-size: calc(13.5px * var(--mt, 1)); color: var(--text); }
  .report { display: grid; gap: 12px; border-top: 1px solid var(--seam); padding-top: 12px; }
  .report h3 { color: var(--you); margin-bottom: 3px; }
  .err { color: var(--death); }
  input {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--seam-strong);
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    height: 32px;
    padding: 0 10px;
  }
  @container (max-width: 58.3333em) {
    .split { grid-template-columns: minmax(0, 1fr); }
  }
</style>
