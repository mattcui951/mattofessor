<script lang="ts">
  /** Augments taken with the comp: average place and how many boards, and the average place by pick slot. Never a win rate. */
  import TftIcon from './TftIcon.svelte';
  import { dec, num } from '../../lib/format';
  import { t } from '../../lib/i18n.svelte';
  import { isRiotRegion, type TftComp } from '../../lib/tft';
  import { currentRegion, label } from '../../lib/tft.svelte';

  let { comp, floor }: { comp: TftComp; floor: number } = $props();
  const augs = $derived([...comp.augments].sort((a, b) => a.avgPlace - b.avgPlace));
  const slot = (v: number | undefined) => (v && Number.isFinite(v) ? dec(v, 2) : '-');
</script>

<section class="tft-sect">
  <h4 class="tft-h">{t('tft.augments')}<small>{t('tft.optionFloor', floor)}</small></h4>
  {#if isRiotRegion(currentRegion())}
    <div class="tft-empty"><b>{t('tft.noAugmentsRiot')}</b>{t('tft.noAugmentsRiotHint')}</div>
  {:else if augs.length}
    <table class="tt">
      <thead>
        <tr><th>{t('tft.augment')}</th><th>{t('tft.avgPlace')}</th><th title={t('tft.pickTip')}>{t('tft.pick1')}</th><th title={t('tft.pickTip')}>{t('tft.pick2')}</th><th title={t('tft.pickTip')}>{t('tft.pick3')}</th><th>n</th></tr>
      </thead>
      <tbody>
        {#each augs as a (a.id)}
          <tr>
            <td class="who"><TftIcon kind="augment" id={a.id} size={28} round title="" />{label('augment', a.id)}</td>
            <td title={t('tft.placeTip', dec(a.avgPlace, 2), '-', num(a.boards))}>{dec(a.avgPlace, 2)}</td>
            <td>{slot(a.byPick[0])}</td>
            <td>{slot(a.byPick[1])}</td>
            <td>{slot(a.byPick[2])}</td>
            <td title={t('tft.boardsTip', num(a.boards))}>{num(a.boards)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <p class="tft-note">{t('tft.augmentsNote')}</p>
  {:else}
    <div class="tft-empty"><b>{t('tft.noAugments')}</b></div>
  {/if}
</section>
