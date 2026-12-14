/**
 * One floating card for whatever the pointer (or keyboard focus) is on: an item, augment or
 * spell on the Hextech ARAM pages, a chart point. Drawn by `HoverLayer` above everything, so it
 * is never cut off by a scrolling row.
 */
import type { RefTarget } from './tft-ref';

export type HoverStat = { label: string; value: string; tone?: 'up' | 'down' | '' };
export type HoverInfo = {
  icon?: string | null;
  round?: boolean;
  /** White artwork (augments): `Img`'s dark plate. */
  plate?: boolean;
  title: string;
  /** A short line under the title (rarity, kind). */
  sub?: string;
  subTone?: 'prismatic' | 'gold' | 'silver' | '';
  /** What it does: the game's tooltip markup (`RichText`). */
  body?: string;
  stats: HoverStat[];
  note?: string;
  /** A TFT unit, trait, item or augment: `HoverLayer` draws its reference card (`TftRefCard`) instead of the fields above. */
  ref?: RefTarget;
  /** Milliseconds to wait before showing (dense pages); a card already open is swapped at once. */
  delay?: number;
};

export const hover = $state({ info: null as HoverInfo | null, rect: null as DOMRect | null });

let hideTimer: ReturnType<typeof setTimeout> | undefined;
let anchor: Element | null = null;

export function showHover(el: Element, info: HoverInfo) {
  clearTimeout(hideTimer);
  anchor = el;
  hover.info = info;
  hover.rect = el.getBoundingClientRect();
}

export function hideHover() {
  clearTimeout(hideTimer);
  // A short grace keeps the card from flickering between neighbours.
  hideTimer = setTimeout(() => {
    anchor = null;
    hover.info = null;
    hover.rect = null;
  }, 60);
}

/** `use:tip={() => info}`: shows the card on hover and focus. */
export function tip(node: HTMLElement | SVGElement, get: () => HoverInfo | null, focusOnly = false) {
  let current = get;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const on = () => {
    if (focusOnly && !node.matches(':focus-visible')) return;
    const info = current();
    if (!info) return;
    clearTimeout(timer);
    if (info.delay && !hover.info) timer = setTimeout(() => showHover(node, info), info.delay);
    else showHover(node, info);
  };
  const off = () => {
    clearTimeout(timer);
    // Removing icons inside the previous card must not close its replacement.
    if (anchor === node) hideHover();
  };
  if (!focusOnly) node.addEventListener('mouseenter', on);
  node.addEventListener('focus', on);
  if (!focusOnly) node.addEventListener('mouseleave', off);
  if (focusOnly) node.addEventListener('click', off);
  node.addEventListener('blur', off);
  return {
    update(next: () => HoverInfo | null) {
      current = next;
    },
    destroy() {
      node.removeEventListener('mouseenter', on);
      node.removeEventListener('focus', on);
      node.removeEventListener('mouseleave', off);
      node.removeEventListener('click', off);
      node.removeEventListener('blur', off);
      off();
    },
  };
}

/** Let a keyboard user inspect a row without adding a tab stop for every icon in it. */
export function focusTip(node: HTMLElement, get: () => HoverInfo | null) {
  return tip(node, get, true);
}
