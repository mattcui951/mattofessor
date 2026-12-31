import { beforeEach, expect, it, vi } from 'vitest';
import type { TftPin } from '../tft-pin';

const tftPinSet = vi.fn();
vi.mock('../api', () => ({ api: { tftPinSet } }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));

beforeEach(() => {
  tftPinSet.mockReset();
});

it('keeps the earlier pin when the command fails', async () => {
  const { pinned, setPin } = await import('../tft-pin.svelte');
  const a = { v: 1, name: 'A' } as TftPin;
  await setPin(a);
  expect(pinned.pin).toEqual(a);
  tftPinSet.mockRejectedValue(new Error('disk full'));
  await expect(setPin({ ...a, name: 'B' })).rejects.toThrow('disk full');
  await expect(setPin(null)).rejects.toThrow('disk full');
  expect(pinned.pin).toEqual(a);
});
