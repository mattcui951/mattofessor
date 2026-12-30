<script lang="ts">
  import { LOCALES, locale } from '../lib/locales';
  import Select from '../components/Select.svelte';
  import HotkeyInput from '../components/HotkeyInput.svelte';
  import Segmented from '../components/Segmented.svelte';
  import Toggle from '../components/Toggle.svelte';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import { api } from '../lib/api';
  import { t } from '../lib/i18n.svelte';
  import { isMac } from '../lib/platform';
  import { zoom } from '../lib/zoom.svelte';
  import { appearance } from '../lib/appearance.svelte';
  import { forgetPlayers } from '../lib/profiles.svelte';
  import { app, checkUpdate, errorText, go, inGame, installUpdate, releaseUrl, toast, updateSettings } from '../lib/state.svelte';
  import { ago } from '../lib/format';
  import { hasKey } from '../lib/i18n.svelte';
  import Icon from '../components/Icon.svelte';
  import ThemeCard from '../components/ThemeCard.svelte';
  import FullscreenNotice from '../components/FullscreenNotice.svelte';
  import type { AutoAccept, OverlaySize, Settings } from '../lib/types';
  import { MAX_SCALE, MIN_OVERLAY_OPACITY, MIN_SCALE, OVERLAY_SIZES, overlayOpacity } from '../lib/appearance.svelte';
  import { content, loadContent } from '../lib/content.svelte';

  loadContent();

  const s = $derived(app.settings);
  /** The in-game windows' opacity setting (null: the theme's, `themeOpacity`). */
  const opacity = $derived(overlayOpacity(s?.overlayOpacity));
  const themeOpacity = $derived(appearance.theme.overlayOpacity);

  // The group list beside the page, and the group in view.
  let pageEl = $state<HTMLElement>();
  let inView = $state('general');
  const toc = $derived([
    { id: 'general', label: t('settings.general') },
    { id: 'appearance', label: t('appearance.title') },
    { id: 'champ', label: t('live.champSelect') },
    { id: 'game', label: t('settings.ingame') },
    { id: 'augments', label: t('capture.title') },
    { id: 'data', label: t('settings.privacy') },
    { id: 'about', label: t('settings.aboutTitle') },
  ]);
  /** A jumped-to group stays marked, however far it could scroll, until the player moves. */
  let jumped = false;
  function jumpTo(id: string) {
    jumped = true;
    inView = id;
    pageEl?.querySelector('#s-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  // In view: the last group that starts near the top of the page; at the very end, the last group.
  function markInView() {
    if (jumped || !pageEl) return;
    const all = [...pageEl.querySelectorAll('section[id^="s-"]')];
    const line = pageEl.getBoundingClientRect().top + pageEl.clientHeight * 0.25;
    const end = pageEl.scrollTop + pageEl.clientHeight >= pageEl.scrollHeight - 2;
    const top = end ? all.at(-1) : all.findLast((el) => el.getBoundingClientRect().top <= line);
    inView = (top ?? all[0]).id.slice(2);
  }

  // The key guide asks for the Riot key. Asked once: coming back to the page opens it at the top.
  let riotHead = $state<HTMLElement>();
  let keyField = $state<HTMLInputElement>();
  $effect(() => {
    if (!keyField || app.route.name !== 'settings' || !app.route.section) return;
    delete app.route.section;
    jumped = true;
    inView = 'data';
    riotHead?.scrollIntoView({ block: 'start' });
    keyField.focus({ preventScroll: true });
  });

  const u = $derived(app.update);
  const updateLine = $derived.by(() => {
    if (u.phase === 'checking') return { color: 'var(--objective)', text: t('update.checking') };
    if (u.phase === 'downloading') {
      const v = u.version ?? '';
      const text = u.progress == null ? t('update.downloadingNoPct', v) : t('update.downloading', v, Math.round(u.progress * 100));
      return { color: 'var(--you)', text };
    }
    if (u.phase === 'installing') return { color: 'var(--you)', text: t('update.installing', u.version ?? '') };
    if (u.version) return { color: 'var(--you)', text: t('update.available', u.version) };
    if (u.phase === 'error') return { color: 'var(--warn)', text: t('update.failed') };
    if (u.checkedAt) return { color: 'var(--win)', text: t('update.upToDate', ago(u.checkedAt)) };
    return { color: 'var(--text-3)', text: t('update.notChecked') };
  });

  let riotKey = $state('');
  let savingKey = $state(false);
  const riotColor = $derived(
    { ok: 'var(--win)', invalid: 'var(--death)', unreachable: 'var(--warn)', unchecked: 'var(--objective)', none: 'var(--text-3)' }[app.riotStatus],
  );

  let confirmClear = $state(false);
  let clearing = $state(false);
  let cleared = $state(false);
  async function clearPlayerData() {
    clearing = true;
    try {
      await api.clearPlayerData();
      forgetPlayers();
      confirmClear = false;
      cleared = true;
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      clearing = false;
    }
  }

  let captures = $state(0);
  // Whether the system can read the augment cards (the game's language, the screen).
  let reader = $state<Awaited<ReturnType<typeof api.cardReaderStatus>> | null>(null);
  $effect(() => {
    app.connected;
    api.cardReaderStatus().then((r) => (reader = r), () => (reader = null));
  });
  async function refreshCaptures() {
    try {
      captures = (await api.captureInfo()).count;
    } catch {
      /* preview */
    }
  }
  $effect(() => {
    refreshCaptures();
  });

  async function saveKey(key: string) {
    savingKey = true;
    try {
      app.riotStatus = await api.setRiotKey(key);
      riotKey = '';
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      savingKey = false;
    }
  }
</script>

{#snippet toggleRow(label: string, key: keyof Settings)}
  <div class="row">
    <span>{label}</span>
    <Toggle checked={Boolean(s?.[key])} {label} onchange={(v) => updateSettings({ [key]: v })} />
  </div>
{/snippet}

<!-- Any of these is the player moving: the marked group follows the scroll again. -->
<svelte:window onwheel={() => (jumped = false)} onpointerdown={() => (jumped = false)} onkeydown={() => (jumped = false)} />

<div class="page" bind:this={pageEl} onscroll={markInView}>
  {#if s}
    <!-- The groups, to jump to; the one in view is marked. -->
    <nav class="toc" aria-label={t('settings.title')}>
      {#each toc as x (x.id)}
        <button class:on={inView === x.id} aria-current={inView === x.id ? 'true' : undefined} onclick={() => jumpTo(x.id)}>{x.label}</button>
      {/each}
    </nav>
    <div class="col">
      <h2>{t('settings.title')}</h2>

      <section id="s-general">
        <h3>{t('settings.general')}</h3>
        <div class="panel">
          <div class="item">
            <div class="row">
              <span>{t('settings.language')}</span>
              <div class="lang">
                <Select
                  label={t('settings.language')}
                  value={s.language}
                  options={[{ value: 'auto', label: t('settings.language.auto') }, ...LOCALES.map((l) => ({ value: l.id, label: l.name }))]}
                  onchange={(v) => updateSettings({ language: v })}
                />
              </div>
            </div>
          </div>
          <div class="item">
            {@render toggleRow(t(isMac ? 'settings.startAtLogin' : 'settings.startWithWindows'), 'startWithWindows')}
          </div>
          <h4>{t('update.title')}</h4>
          <div class="item">
            <div class="row">
              <span class="status"><i style="background:{updateLine.color}"></i>{updateLine.text}<span class="ver">{t('update.version', app.version)}</span></span>
              <div class="actions">
                {#if u.version}
                  <button class="btn primary" disabled={inGame() || u.phase === 'downloading' || u.phase === 'installing'} onclick={installUpdate}>
                    <Icon name="download" size={16} />{t('update.now')}
                  </button>
                  <button class="btn" onclick={() => openUrl(releaseUrl(u.version!))}>{t('update.whatsNew')}</button>
                {:else}
                  <button class="btn" disabled={u.phase === 'checking'} onclick={checkUpdate}><Icon name="refresh" size={16} />{t('update.check')}</button>
                {/if}
              </div>
            </div>
            {#if u.error && u.phase !== 'checking'}<p class="note">{u.error}</p>{/if}
          </div>
          <div class="item">
            {@render toggleRow(t('update.auto'), 'checkUpdates')}
            <p class="note">{t('update.note')}</p>
          </div>
        </div>
      </section>

      <section id="s-appearance">
        <h3>{t('appearance.title')}</h3>
        <div class="panel">
          <div class="item">
            <div class="appearance">
              <div class="current">
                <ThemeCard
                  theme={appearance.theme}
                  name={hasKey(`theme.${appearance.theme.id}`) ? t(`theme.${appearance.theme.id}`) : appearance.theme.name}
                  active={false}
                  onpick={() => go({ name: 'appearance' })}
                />
              </div>
              <div class="ap-text">
                <p>{t('appearance.summary')}</p>
                <button class="btn primary" onclick={() => go({ name: 'appearance' })}><Icon name="layout" size={16} />{t('appearance.open')}</button>
              </div>
            </div>
          </div>
          <div class="item">
            <div class="row">
              <span>{t('zoom.label')}</span>
              <div class="zoom">
                <button type="button" class="btn sm" aria-label={t('zoom.out')} title={t('zoom.out')} disabled={appearance.scale <= MIN_SCALE} onclick={() => zoom(-1)}>-</button>
                <span class="num pct">{Math.round(appearance.scale * 100)}%</span>
                <button type="button" class="btn sm" aria-label={t('zoom.in')} title={t('zoom.in')} disabled={appearance.scale >= MAX_SCALE} onclick={() => zoom(1)}>+</button>
                <button type="button" class="btn sm ghost" disabled={appearance.scale === 1} onclick={() => zoom(0)}>{t('zoom.reset')}</button>
              </div>
            </div>
            <p class="note">{t('zoom.note')}</p>
            <p class="note">{t(isMac ? 'appearance.zoomKeysMac' : 'appearance.zoomKeys')}</p>
          </div>
        </div>
      </section>

      <section id="s-champ">
        <h3>{t('live.champSelect')}</h3>
        <div class="panel">
          <div class="item">
            {@render toggleRow(t('settings.openInChampSelect'), 'openInChampSelect')}
          </div>
          <div class="item">
            <div class="row">
              <span>{t('settings.autoAccept')}</span>
              <Segmented
                label={t('settings.autoAccept')}
                value={s.autoAccept ?? 'off'}
                options={(['off', 'hextech', 'all'] as const).map((v) => ({ value: v, label: t(`settings.autoAccept.${v}`) }))}
                onchange={(v) => updateSettings({ autoAccept: v as AutoAccept })}
              />
            </div>
            <p class="note">{t('settings.autoAcceptNote')}</p>
          </div>
          <h4>{t('settings.imports')}</h4>
          <div class="item">
            {@render toggleRow(t('settings.autoRunes'), 'autoImportRunes')}
          </div>
          <div class="item">
            {@render toggleRow(t('settings.autoItems'), 'autoImportItems')}
            <p class="note">{t('settings.autoNote')}</p>
          </div>
        </div>
      </section>

      <section id="s-game">
        <h3>{t('settings.ingame')}</h3>
        <div class="panel">
          <h4>{t('settings.hotkeys')}</h4>
          <div class="item">
            <div class="row">
              <span>{t('settings.hotkeyOverlay')}</span>
              <HotkeyInput value={s.hotkeyOverlay} label={t('settings.hotkeyOverlay')} onchange={(v) => updateSettings({ hotkeyOverlay: v })} />
            </div>
          </div>
          <div class="item">
            <div class="row">
              <span>{t('settings.hotkeySpells')}</span>
              <HotkeyInput value={s.hotkeySpells} label={t('settings.hotkeySpells')} onchange={(v) => updateSettings({ hotkeySpells: v })} />
            </div>
            <p class="note">{t('settings.hotkeyNote')}</p>
          </div>
          <h4>{t('panel.title')}</h4>
          <div class="item">
            {@render toggleRow(t('settings.showDuringLoading'), 'showDuringLoading')}
          </div>
          <div class="item">
            <div class="row">
              <span>{t('panel.size')}</span>
              <Segmented
                label={t('panel.size')}
                value={s.overlaySize ?? 'regular'}
                options={OVERLAY_SIZES.map((v) => ({ value: v, label: t(`panel.size.${v}`) }))}
                onchange={(v) => updateSettings({ overlaySize: v as OverlaySize })}
              />
            </div>
            <p class="note">{t('panel.sizeNote')}</p>
          </div>
          <div class="item">
            <div class="row">
              <span>{t('panel.opacity')}</span>
              <span class="opacity">
                <input
                  type="range"
                  min={MIN_OVERLAY_OPACITY * 100}
                  max="100"
                  step="1"
                  value={Math.round((opacity ?? themeOpacity) * 100)}
                  aria-label={t('panel.opacity')}
                  oninput={(e) => updateSettings({ overlayOpacity: Number(e.currentTarget.value) / 100 }, { debounce: true })}
                />
                <span class="num val">{Math.round((opacity ?? themeOpacity) * 100)}%</span>
                <button class="btn sm ghost" disabled={opacity === null} onclick={() => updateSettings({ overlayOpacity: 0 })}>{t('panel.opacityTheme')}</button>
              </span>
            </div>
            <p class="note">{t('panel.opacityNote')}</p>
          </div>
          <div class="item">
            {@render toggleRow(t('panel.goldDiff'), 'goldDiff')}
            <p class="note">{t('panel.goldDiffNote')}</p>
          </div>
          <div class="item"><FullscreenNotice always /></div>
          <h4>{t('settings.spellTimers')}</h4>
          <div class="item">
            {@render toggleRow(t('settings.spellsOnStart'), 'spellsOnStart')}
          </div>
          <div class="item">
            {@render toggleRow(t('panel.lockSpells'), 'lockSpells')}
          </div>
          <div class="item">
            <div class="actions end">
              <button class="btn sm" disabled={!s.spellsPos} onclick={() => updateSettings({ spellsPos: null })}>{t('panel.resetSpells')}</button>
            </div>
          </div>
          <h4>{t('settings.tftTitle')}</h4>
          <div class="item">
            {@render toggleRow(t('settings.tftCardOnStart'), 'tftCardOnStart')}
            <p class="note">{t('settings.tftCardNote', s.hotkeyOverlay)}</p>
          </div>
        </div>
      </section>

      <section id="s-augments">
        <h3>{t('capture.title')}</h3>
        <div class="panel">
          <div class="item">
            {@render toggleRow(t('cards.toggle'), 'cardReader')}
            <p class="note">{t(isMac ? 'cards.noteMac' : 'cards.note')}</p>
            {#if s.cardReader && reader?.screenBlocked}
              <div class="ocr-warn">
                <b>{t('cards.noScreen')}</b>
                <span>{t('cards.screenHow')}</span>
                <button type="button" class="btn sm" onclick={() => api.allowScreenCapture()}>{t('cards.screenOpen')}</button>
              </div>
            {/if}
            {#if s.cardReader && reader?.missing}
              {@const game = locale(reader.gameLang ?? 'en')}
              <div class="ocr-warn">
                <b>{t('cards.noOcr', game.name)}</b>
                <span>{t('cards.ocrHow', game.name)}</span>
                <code>{`Add-WindowsCapability -Online -Name "Language.OCR~~~${game.tag}~0.0.1.0"`}</code>
              </div>
            {/if}
          </div>
          <div class="item">
            {@render toggleRow(t('capture.toggle'), 'captureAugments')}
            <p class="note">{t('capture.note')}</p>
            <div class="row">
              <span class="note">{t('capture.count', captures)}</span>
              <div class="actions">
                <button type="button" class="btn sm" onclick={() => api.openCaptures()}><Icon name="folder" size={15} />{t('capture.open')}</button>
                <button type="button" class="btn sm ghost" disabled={captures === 0} onclick={async () => { await api.deleteCaptures(); refreshCaptures(); }}>{t('capture.delete')}</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="s-data">
        <h3>{t('settings.privacy')}</h3>
        <div class="panel">
          <h4 bind:this={riotHead}>{t('riot.title')}</h4>
          <div class="item loose">
            <p class="note">{t('riot.why')}</p>
            <div class="status"><i style="background:{riotColor}"></i>{t(`riot.status.${app.riotStatus}`)}</div>
            <form class="key-row" onsubmit={(e) => { e.preventDefault(); if (riotKey.trim()) saveKey(riotKey); }}>
              <input class="field" type="password" bind:this={keyField} bind:value={riotKey} placeholder={t('riot.placeholder')} autocomplete="off" spellcheck="false" aria-label={t('riot.title')} />
              <button class="btn primary" disabled={savingKey || !riotKey.trim()}>{savingKey ? t('riot.saving') : t('riot.save')}</button>
              {#if app.riotStatus !== 'none'}<button type="button" class="btn ghost" disabled={savingKey} onclick={() => saveKey('')}>{t('riot.remove')}</button>{/if}
            </form>
            <div class="how">
              <div class="how-title">{t('riot.how')}</div>
              <ol>
                <li>{t('riot.step1')}</li>
                <li>{t('riot.step2')}</li>
                <li>{t('riot.step3')}</li>
              </ol>
              <div class="actions">
                <button type="button" class="btn sm primary" onclick={() => go({ name: 'riotGuide' })}><Icon name="image" size={15} />{t('guide.open')}</button>
                <button type="button" class="btn sm" onclick={() => openUrl('https://developer.riotgames.com/')}>{t('riot.open')}</button>
              </div>
            </div>
            <p class="note">{t(isMac ? 'riot.storedMac' : 'riot.stored')}</p>
          </div>
          <h4>{t('playerData.title')}</h4>
          <div class="item loose">
            <p class="note">{t('playerData.note')}</p>
            {#if confirmClear}
              <p class="note">{t('playerData.confirm')}</p>
              <div class="actions">
                <button type="button" class="btn sm danger solid" disabled={clearing} onclick={clearPlayerData}>{t('playerData.confirmClear')}</button>
                <button type="button" class="btn sm ghost" disabled={clearing} onclick={() => (confirmClear = false)}>{t('tft.bCancel')}</button>
              </div>
            {:else}
              <div class="actions">
                <button type="button" class="btn sm danger" onclick={() => { confirmClear = true; cleared = false; }}><Icon name="trash" size={14} />{t('playerData.clear')}</button>
              </div>
            {/if}
            {#if cleared}<p class="note" role="status">{t('playerData.done')}</p>{/if}
          </div>
        </div>
      </section>

      <section id="s-about">
        <h3>{t('settings.aboutTitle')}</h3>
        <div class="panel">
          <div class="item loose">
            <p class="note">{t('settings.about', app.version)}</p>
            <p class="note">{t('settings.legal')}</p>
            <div class="actions">
              <button type="button" class="btn sm" onclick={() => go({ name: 'licences' })}>{t('licences.open')}</button>
            </div>
          </div>
          {#if content.status.canEdit}
            <h4>{t('settings.adminTitle')}</h4>
            <div class="item">
              {@render toggleRow(t('settings.admin'), 'admin')}
              <p class="note">{t('settings.adminNote')}</p>
            </div>
          {/if}
          <div class="item quit">
            <div class="actions end">
              <button class="btn danger" onclick={() => api.quitApp()}>{t('settings.quit')}</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  {/if}
</div>

<style>
  .ocr-warn {
    display: grid;
    gap: 4px;
    margin: 6px 0 10px;
    padding: 10px 12px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--warn) 10%, var(--panel));
    border: 1px solid color-mix(in oklab, var(--warn) 40%, var(--seam));
    font-size: 12.5px;
  }
  .ocr-warn span {
    color: var(--text-2);
  }
  .ocr-warn .btn {
    justify-self: start;
    margin-top: 4px;
  }
  .ocr-warn code {
    font-size: 11.5px;
    user-select: all;
    color: var(--text-2);
    background: var(--bg-sunk);
    border-radius: var(--r-sm);
    padding: 4px 6px;
    word-break: break-all;
  }
  .page {
    height: 100%;
    overflow-y: auto;
    display: grid;
    grid-template-columns: 190px minmax(0, 680px);
    align-items: start;
  }
  .toc {
    position: sticky;
    top: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
    padding: 64px 10px 20px 16px;
  }
  .toc button {
    text-align: left;
    overflow-wrap: anywhere;
    padding: 6px 10px;
    border-radius: var(--r-md);
    color: var(--text-3);
    font-size: 12.5px;
    transition: background 120ms, color 120ms;
  }
  .toc button:hover {
    background: var(--panel-2);
    color: var(--text);
  }
  .toc button.on {
    color: var(--text);
    background: var(--panel-2);
    box-shadow: inset 2px 0 0 var(--you);
  }
  section[id] {
    scroll-margin-top: 16px;
  }
  /* The app keeps a 740px wide frame; this page reflows instead, so zoom never scrolls it sideways. */
  :global(.frame:has(.page > .toc)) {
    min-width: 0;
  }
  .col {
    max-width: 680px;
    padding: 22px 28px 40px;
    display: grid;
    gap: 28px;
  }
  h2 {
    font-size: 22px;
  }
  h3 {
    font-size: 17px;
    margin-bottom: 10px;
  }
  h4 {
    padding: 14px 16px 4px;
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-3);
  }
  .panel {
    background: var(--panel);
    border: 1px solid var(--seam);
    border-radius: var(--r-lg);
  }
  /* A row and its note are one item: the line goes between items, never above a note. */
  .item {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    justify-items: start;
    padding: 8px 16px;
  }
  .item:has(> .note:last-child) {
    padding-bottom: 14px;
  }
  /* Blocks that are not a row and its note keep more air between their parts. */
  .item.loose {
    gap: 8px;
    padding-bottom: 14px;
  }
  .item:empty {
    display: none;
  }
  .panel > * + * {
    border-top: 1px solid var(--seam);
  }
  .panel > h4 + * {
    border-top: 0;
  }
  .row {
    justify-self: stretch;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 16px;
    min-height: 36px;
  }
  /* A control that dropped under its label stays in the right-hand column. */
  .row > :global(:not(:first-child)) {
    margin-left: auto;
  }
  /* The label wraps first; the control drops below it only when both cannot share a line. */
  .row > span:first-child {
    flex: 1 1 160px;
  }
  /* Zoomed far in, the choices go onto a second line. */
  .row :global(.seg) {
    flex-wrap: wrap;
    max-width: 100%;
  }
  /* A long option (Russian, a narrow window) takes two lines instead of running off the page. */
  .row :global(.seg button) {
    flex: 1 1 auto;
    white-space: normal;
    height: auto;
    min-height: 26px;
    line-height: 1.2;
    padding-block: 3px;
  }
  .note {
    color: var(--text-3);
    font-size: 12.5px;
  }
  .appearance {
    justify-self: stretch;
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    align-items: center;
  }
  .ap-text {
    flex: 1 1 220px;
    display: grid;
    gap: 10px;
    justify-items: start;
    color: var(--text-2);
    font-size: 13px;
  }
  .current {
    flex: 0 0 170px;
  }
  .status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-2);
  }
  .status i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
  }
  .key-row {
    justify-self: stretch;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .key-row .field {
    flex: 1 1 180px;
    min-width: 0;
    font-family: Consolas, ui-monospace, monospace;
  }
  .how {
    justify-self: stretch;
    background: var(--panel);
    border: 1px solid var(--seam);
    border-radius: var(--r-lg);
    padding: 12px 14px;
    display: grid;
    gap: 8px;
    justify-items: start;
  }
  .actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .actions.end {
    justify-self: end;
  }
  /* Quitting is set apart from the rest of About. */
  .quit {
    padding-block: 20px 16px;
  }
  .how-title {
    font-weight: 600;
    font-size: 13px;
  }
  .how ol {
    margin: 0;
    padding-left: 18px;
    display: grid;
    gap: 5px;
    color: var(--text-2);
    font-size: 12.5px;
  }
  .ver {
    margin-left: 4px;
    color: var(--text-3);
  }
  .lang {
    width: 220px;
    max-width: 100%;
  }
  .zoom {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .pct {
    min-width: 4ch;
    text-align: center;
  }
  .opacity {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: 10px;
  }
  .opacity input {
    width: 160px;
    max-width: 100%;
  }
  /* Zoomed far in (or a very narrow window): a slimmer group list and less padding. */
  @media (max-width: 800px) {
    .page {
      grid-template-columns: 154px minmax(0, 1fr);
    }
    .toc {
      padding-inline: 8px 0;
    }
    .col {
      padding-inline: 14px;
    }
  }
  .val {
    min-width: 3em;
    text-align: right;
    color: var(--text-2);
    font-size: 12.5px;
  }
</style>
