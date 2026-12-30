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
  import Licences from './views/Licences.svelte';
  import Settings from './views/Settings.svelte';
  import TftAugments from './views/TftAugments.svelte';
  import TftBuilder from './views/TftBuilder.svelte';
  import TftLists from './views/TftLists.svelte';
  import TftRecipes from './views/TftRecipes.svelte';
  import TftTables from './views/TftTables.svelte';
  import TftComps from './views/TftComps.svelte';
  import TftItems from './views/TftItems.svelte';
  import TftTraits from './views/TftTraits.svelte';
  import TftTrends from './views/TftTrends.svelte';
  import TftUnits from './views/TftUnits.svelte';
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
    <div class="frame">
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
          {:else if app.route.name === 'tftUnits'}
            <TftUnits patch={app.route.patch} tier={app.route.tier} unit={app.route.unit} />
          {:else if app.route.name === 'tftItems'}
            <TftItems patch={app.route.patch} tier={app.route.tier} item={app.route.item} />
          {:else if app.route.name === 'tftTraits'}
            <TftTraits patch={app.route.patch} tier={app.route.tier} />
          {:else if app.route.name === 'tftAugments'}
            <TftAugments patch={app.route.patch} tier={app.route.tier} />
          {:else if app.route.name === 'tftTrends'}
            <TftTrends tier={app.route.tier} kind={app.route.kind} id={app.route.id} />
          {:else if app.route.name === 'tftBuilder'}
            {#key app.route.code}<TftBuilder code={app.route.code} />{/key}
          {:else if app.route.name === 'tftLists'}
            <TftLists list={app.route.list} />
          {:else if app.route.name === 'tftTables'}
            <TftTables />
          {:else if app.route.name === 'tftRecipes'}
            <TftRecipes item={app.route.item} />
          {:else if app.route.name === 'appearance'}
            <Appearance />
          {:else if app.route.name === 'riotGuide'}
            <RiotGuide />
          {:else if app.route.name === 'licences'}
            <Licences />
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
    overflow: auto;
  }
  /* At high zoom the window has too few CSS pixels: the page scrolls instead of being squashed. */
  .frame {
    flex: 1;
    display: flex;
    min-width: 740px;
    min-height: 440px;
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
    /* Screen-reader labels (absolute, off their scroller) must not give .body a scrollbar. */
    overflow: clip;
  }
  .err {
    max-width: 560px;
    font-size: 12px;
    word-break: break-word;
  }
</style>
