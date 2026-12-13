<script lang="ts">
  import Rail from './components/Rail.svelte';
  import TitleBar from './components/TitleBar.svelte';
  import HoverLayer from './components/HoverLayer.svelte';
  import Toasts from './components/Toasts.svelte';
  import RiotKeyBanner from './components/RiotKeyBanner.svelte';
  import UpdateBanner from './components/UpdateBanner.svelte';
  import ZoomBadge from './components/ZoomBadge.svelte';
  import Builds from './views/Builds.svelte';
  import Live from './views/Live.svelte';
  import Meta from './views/Meta.svelte';
  import Tiers from './views/Tiers.svelte';
  import Guide from './views/Guide.svelte';
  import Patches from './views/Patches.svelte';
  import Profile from './views/Profile.svelte';
  import Appearance from './views/Appearance.svelte';
  import RiotGuide from './views/RiotGuide.svelte';
  import Settings from './views/Settings.svelte';
  import TftComps from './views/TftComps.svelte';
  import { app, navKeys } from './lib/state.svelte';
  import { t } from './lib/i18n.svelte';
  import { logError } from './lib/errors';
  import { gameEnded, startAutoRefresh } from './lib/profiles.svelte';
  import { installZoom } from './lib/zoom.svelte';

  startAutoRefresh();
  $effect(() => installZoom());
  $effect(() => navKeys());
  let epoch = 0;
  $effect(() => {
    // A game ended: the signed-in account has a new game to add.
    if (app.profileEpoch !== epoch) {
      epoch = app.profileEpoch;
      gameEnded();
    }
  });
</script>

<div class="shell">
  <TitleBar />
  <div class="body">
    <Rail />
    <div class="content">
      <UpdateBanner />
      <RiotKeyBanner />
      <div class="view">
        <!-- A page that fails while drawing shows the error instead of freezing half drawn. -->
        {#key app.route.name}
        <svelte:boundary onerror={logError}>
        {#if !app.ready}
          <div class="empty"><p>...</p></div>
        {:else if app.route.name === 'profile'}
          {#key app.route.puuid}<Profile puuid={app.route.puuid} />{/key}
        {:else if app.route.name === 'live'}
          <Live />
        {:else if app.route.name === 'builds'}
          {#key `${app.route.championId}-${app.route.mode}`}<Builds championId={app.route.championId} role={app.route.role} mode={app.route.mode} />{/key}
        {:else if app.route.name === 'meta'}
          <Meta mode={app.route.mode} view={app.route.view} augment={app.route.augment} />
        {:else if app.route.name === 'tiers'}
          <Tiers />
        {:else if app.route.name === 'guide'}
          <Guide />
        {:else if app.route.name === 'patches'}
          <Patches />
        {:else if app.route.name === 'tftComps'}
          <TftComps patch={app.route.patch} tier={app.route.tier} comp={app.route.comp} />
        {:else if app.route.name === 'appearance'}
          <Appearance />
        {:else if app.route.name === 'riotGuide'}
          <RiotGuide />
        {:else}
          <Settings />
        {/if}
        {#snippet failed(error, reset)}
          <div class="empty">
            <h3>{t('common.pageError')}</h3>
            <p class="err">{error instanceof Error ? error.message : String(error)}</p>
            <button class="btn" onclick={reset}>{t('common.retry')}</button>
          </div>
        {/snippet}
        </svelte:boundary>
        {/key}
      </div>
    </div>
  </div>
  <Toasts />
  <HoverLayer />
  <ZoomBadge />
</div>

<style>
  .shell {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .body {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .content {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .view {
    flex: 1;
    min-height: 0;
    position: relative;
  }
  .err {
    max-width: 560px;
    font-size: 12px;
    word-break: break-word;
  }
</style>
