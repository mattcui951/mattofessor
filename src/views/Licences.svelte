<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import { t } from '../lib/i18n.svelte';
  import { back } from '../lib/state.svelte';

  // Written by tools/licenses.mjs; part of the app, so it opens offline.
  const text = fetch('/licenses.txt').then((r) => (r.ok ? r.text() : Promise.reject(new Error(`licenses.txt: ${r.status}`))));
</script>

<div class="page">
  <div class="top">
    <button class="btn ghost sm" onclick={back}><Icon name="chevron-left" size={15} />{t('nav.settings')}</button>
    <h2>{t('licences.open')}</h2>
  </div>
  {#await text}
    <p>{t('common.loading')}</p>
  {:then body}
    <pre>{body}</pre>
  {:catch error}
    <p>{error.message}</p>
  {/await}
</div>

<style>
  .page {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px 28px;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  h2 {
    font-size: 22px;
  }
  pre {
    flex: 1;
    min-height: 0;
    margin: 0;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
    font-family: Consolas, ui-monospace, monospace;
    font-size: 12px;
    color: var(--text-2);
    background: var(--bg-sunk);
    border-radius: var(--r-md);
    padding: 12px 14px;
  }
</style>
