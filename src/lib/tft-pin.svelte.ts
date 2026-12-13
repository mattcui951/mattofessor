/**
 * The pinned comp in the main window: loaded from the backend, kept current through the
 * `tft-pin` event, and whether a TFT game is running with a card. The card window itself never
 * uses this (it shows the game's snapshot only).
 */
import { listen } from '@tauri-apps/api/event';
import { api } from './api';
import { isPin, type TftPin } from './tft-pin';

export const pinned = $state({ pin: null as TftPin | null, loaded: false, hasCard: false });
let started = false;

/** The card of the running game exists (the pin was set when the game started). */
export async function refreshCard() {
  try {
    pinned.hasCard = isPin(await api.tftCardGet());
  } catch {
    pinned.hasCard = false;
  }
}

export async function loadPin() {
  if (started) return;
  started = true;
  try {
    const v = await api.tftPinGet();
    pinned.pin = isPin(v) ? v : null;
  } catch {
    pinned.pin = null;
  }
  pinned.loaded = true;
  listen<TftPin | null>('tft-pin', (e) => {
    pinned.pin = isPin(e.payload) ? e.payload : null;
  });
}

export async function setPin(pin: TftPin | null) {
  await api.tftPinSet(pin);
  pinned.pin = pin;
}
