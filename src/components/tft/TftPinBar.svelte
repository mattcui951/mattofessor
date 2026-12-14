<script lang="ts">
  /**
   * The pinned comp, as a strip: its name and units, open it, unpin it and (in a TFT game that
   * started with a card) show the card. Used at the top of the Comps screen and in the Live
   * page's TFT state. A static reference chosen before the game: it never reads the game.
   */
  import Icon from '../Icon.svelte';
  import TftUnit from './TftUnit.svelte';
  import { api } from '../../lib/api';
  import { t } from '../../lib/i18n.svelte';
  import { app, errorText, toast } from '../../lib/state.svelte';
  import { loadNames } from '../../lib/tft.svelte';
  import { pinned, refreshCard, setPin } from '../../lib/tft-pin.svelte';

  let { onopen }: { onopen?: () => void } = $props();

  const pin = $derived(pinned.pin);
  const inGame = $derived(app.live.mode === 'TFT' && ['InProgress', 'GameStart', 'Reconnect'].includes(app.live.phase));
  $effect(() => {
    // The Comps page owns its selected patch's names. Only Live needs the pinned version.
    if (pin && !onopen) loadNames(pin.ddVersion);
  });
  $effect(() => {
    app.live.phase;
    app.live.mode;
    pin;
    if (inGame) refreshCard();
    else pinned.hasCard = false;
  });

  async function unpin() {
    try {
      await setPin(null);
    } catch (e) {
      toast(errorText(e), 'error');
    }
  }
</script>

{#if pin}
  <section class="pinbar" aria-label={t('tft.pin.label')}>
    <span class="stamp"><Icon name="pin" size={13} />{t('tft.pin.label')}</span>
    <b class="nm">{pin.name}</b>
    <span class="us">{#each pin.board as u (u.unit)}<TftUnit id={u.unit} size={24} core={u.core} stars={u.stars} />{/each}</span>
    <span class="acts">
      {#if onopen}<button class="btn sm ghost" onclick={onopen}>{t('tft.pin.open')}</button>{/if}
      {#if inGame && pinned.hasCard}<button class="btn sm" onclick={() => api.toggleTftCard()}>{t('tft.pin.showCard')}</button>{/if}
      <button class="btn sm ghost" onclick={unpin}>{t('tft.pin.unpin')}</button>
    </span>
    {#if inGame}<small class="note">{pinned.hasCard ? t('tft.pin.nextGame') : t('tft.pin.noCardNow')}</small>{/if}
  </section>
{/if}

<style>
  .pinbar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    padding: 8px 12px;
    border: 1px dashed color-mix(in oklab, var(--you) 55%, var(--seam-strong));
    border-radius: var(--r-lg);
    background: color-mix(in oklab, var(--you) 6%, var(--bg-sunk));
  }
  .stamp {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 20px;
    padding: 0 8px;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--you) 18%, transparent);
    color: var(--you);
    font: 700 11px var(--font-score);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .nm {
    font: 600 14px var(--font-score);
  }
  .us {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    flex: 1 1 200px;
    min-width: 0;
  }
  .acts {
    display: flex;
    gap: 6px;
  }
  .note {
    flex-basis: 100%;
    color: var(--text-3);
    font-size: 12px;
  }
</style>
