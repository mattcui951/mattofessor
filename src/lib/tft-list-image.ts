/**
 * Draws a comp list as a PNG with a canvas (no dependency): a title, then one row per tier with its
 * coloured name block and a tile per comp (carry icon and name). Icons come from Data Dragon; one that
 * does not load is drawn as a plain tile with the name, so the image always comes out.
 */
import type { CompList } from './tft-tools';

export type ListImageEntry = { id: string; name: string; icon: string | null; note?: string };

const W = 1000;
const LABEL = 96;
const TILE_W = 84;
const TILE_H = 92;
const GAP = 6;
const PAD = 14;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function css(name: string, fallback: string): string {
  const v = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** Colours of tier rows by position (the app's tier colours); beyond the fifth a neutral. */
const TIER_VARS = ['--objective', '--win', '--you', '--text-3', '--death'];
export const tierColor = (index: number) => `var(${TIER_VARS[index] ?? '--text-3'})`;

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}...`).width > max) s = s.slice(0, -1);
  return `${s}...`;
}

/** The PNG of a list; `entry` gives each comp's name and icon url. */
export async function renderListPng(list: CompList, entry: (id: string) => ListImageEntry, subtitle = ''): Promise<Blob> {
  const per = Math.max(1, Math.floor((W - LABEL - PAD * 2 + GAP) / (TILE_W + GAP)));
  const rows = list.tiers.map((t) => Math.max(1, Math.ceil(t.comps.length / per)));
  const rowH = rows.map((r) => r * (TILE_H + GAP) + GAP + 8);
  const head = 64;
  const H = head + rowH.reduce((a, b) => a + b, 0) + PAD;
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  const bg = css('--bg', '#101317');
  const panel = css('--panel', '#161a20');
  const panel3 = css('--panel-3', '#242a33');
  const text = css('--text', '#e9edf2');
  const dim = css('--text-3', '#8893a0');
  const seam = css('--seam', '#262c35');
  const font = css('--font-ui', 'Segoe UI, system-ui, sans-serif');
  const score = css('--font-score', font);
  const color = (v: string) => css(v.replace(/^var\((.*)\)$/, '$1'), '#8893a0');

  const entries = new Map<string, ListImageEntry>();
  for (const t of list.tiers) for (const id of t.comps) entries.set(id, entry(id));
  const imgs = new Map<string, HTMLImageElement | null>();
  await Promise.all([...entries.values()].map(async (e) => imgs.set(e.id, e.icon ? await loadImage(e.icon) : null)));

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = text;
  ctx.font = `600 24px ${score}`;
  ctx.fillText(fit(ctx, list.name, W - PAD * 2), PAD, 32);
  ctx.fillStyle = dim;
  ctx.font = `500 12px ${font}`;
  ctx.fillText(fit(ctx, subtitle, W - PAD * 2), PAD, 52);

  let y = head;
  list.tiers.forEach((tier, ti) => {
    const h = rowH[ti];
    ctx.fillStyle = panel;
    ctx.fillRect(PAD, y, W - PAD * 2, h - 4);
    ctx.fillStyle = color(tierColor(ti));
    ctx.fillRect(PAD, y, LABEL - 8, h - 4);
    ctx.fillStyle = '#0b0d10';
    ctx.font = `700 ${tier.name.length > 3 ? 18 : 32}px ${score}`;
    ctx.textAlign = 'center';
    ctx.fillText(fit(ctx, tier.name, LABEL - 20), PAD + (LABEL - 8) / 2, y + (h - 4) / 2 + (tier.name.length > 3 ? 6 : 11));
    ctx.textAlign = 'left';
    tier.comps.forEach((id, i) => {
      const e = entries.get(id)!;
      const x = PAD + LABEL + (i % per) * (TILE_W + GAP);
      const ty = y + GAP + Math.floor(i / per) * (TILE_H + GAP);
      ctx.fillStyle = panel3;
      ctx.fillRect(x, ty, TILE_W, TILE_H);
      const img = imgs.get(id);
      if (img) ctx.drawImage(img, x + (TILE_W - 56) / 2, ty + 4, 56, 56);
      else {
        ctx.fillStyle = seam;
        ctx.fillRect(x + (TILE_W - 56) / 2, ty + 4, 56, 56);
      }
      ctx.fillStyle = text;
      ctx.font = `600 10.5px ${font}`;
      ctx.textAlign = 'center';
      const words = e.name.split(' ');
      const l1 = fit(ctx, words.slice(0, Math.ceil(words.length / 2)).join(' '), TILE_W - 6);
      const l2 = fit(ctx, words.slice(Math.ceil(words.length / 2)).join(' '), TILE_W - 6);
      ctx.fillText(l1, x + TILE_W / 2, ty + 72);
      if (l2) ctx.fillText(l2, x + TILE_W / 2, ty + 85);
      ctx.textAlign = 'left';
    });
    y += h;
  });

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
}
