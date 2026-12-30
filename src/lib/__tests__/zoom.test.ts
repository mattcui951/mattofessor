import { describe, expect, it } from 'vitest';
import { windowScale } from '../appearance.svelte';
import { stepScale, zoomKey as zoomKeyOn } from '../zoom.svelte';

// Windows and Linux: Ctrl.
const zoomKey = (e: Parameters<typeof zoomKeyOn>[0]) => zoomKeyOn(e, false);

const key = (key: string, extra: Partial<KeyboardEvent> = {}) => ({ key, code: '', ctrlKey: true, altKey: false, metaKey: false, ...extra });

describe('zoom', () => {
  it('steps by 10% and stays within 50-200%', () => {
    expect(stepScale(1, 1)).toBe(1.1);
    expect(stepScale(1, -1)).toBe(0.9);
    expect(stepScale(1.9, 1)).toBe(2);
    expect(stepScale(2, 1)).toBe(2);
    expect(stepScale(0.5, -1)).toBe(0.5);
  });

  it('steps from 50% to 200% and back without drift', () => {
    const tenths = Array.from({ length: 16 }, (_, i) => (i + 5) / 10);
    let s = 0.5;
    const up = [s];
    while (s < 2) up.push((s = stepScale(s, 1)));
    expect(up).toEqual(tenths);
    const down = [s];
    while (s > 0.5) down.push((s = stepScale(s, -1)));
    expect(down).toEqual([...tenths].reverse());
  });

  it('keeps the in-game windows within 80-140%, not the main window', () => {
    expect(windowScale(0.5, true)).toBe(0.8);
    expect(windowScale(2, true)).toBe(1.4);
    expect(windowScale(1.1, true)).toBe(1.1);
    expect(windowScale(0.5, false)).toBe(0.5);
    expect(windowScale(2, false)).toBe(2);
    expect(windowScale(3, false)).toBe(2);
    expect(windowScale(0, false)).toBe(1);
  });

  it('snaps a slider value between steps to the next step', () => {
    expect(stepScale(1.05, 1)).toBe(1.1);
    expect(stepScale(1.05, -1)).toBe(1);
    expect(stepScale(1.1 + 1e-12, 1)).toBe(1.2);
  });

  it('reads the zoom keys', () => {
    expect(zoomKey(key('='))).toBe(1);
    expect(zoomKey(key('+', { shiftKey: true }))).toBe(1);
    expect(zoomKey(key('-'))).toBe(-1);
    expect(zoomKey(key('0'))).toBe(0);
    expect(zoomKey(key('', { code: 'NumpadAdd' }))).toBe(1);
    expect(zoomKey(key('', { code: 'NumpadSubtract' }))).toBe(-1);
    expect(zoomKey(key('=', { ctrlKey: false }))).toBeNull();
    expect(zoomKey(key('=', { altKey: true }))).toBeNull();
    expect(zoomKey(key('a'))).toBeNull();
  });

  it('uses Command on macOS', () => {
    expect(zoomKeyOn(key('=', { ctrlKey: false, metaKey: true }), true)).toBe(1);
    expect(zoomKeyOn(key('0', { ctrlKey: false, metaKey: true }), true)).toBe(0);
    expect(zoomKeyOn(key('='), true)).toBeNull();
    expect(zoomKeyOn(key('=', { metaKey: true }), false)).toBeNull();
  });
});
