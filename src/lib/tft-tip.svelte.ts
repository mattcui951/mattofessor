/** Hover cards for TFT units, traits, items and augments: the card is drawn from the reference file (`TftRefCard`). */
import type { HoverInfo } from './hover.svelte';
import { hasRef, refAugment, refItem, refSearchText, refTrait, refUnit, type RefKind } from './tft-ref';
import { label, refData } from './tft.svelte';

/** Whether a reference entry exists to show for this id (false while the file loads, or when it is off). */
export const hasTip = (kind: RefKind, id: string) => hasRef(refData(), kind, id);

/** The hover info for an id, or null (the caller keeps its plain name tooltip). `count`: a trait's unit count; `note`: a line under the card. */
export function refTip(kind: RefKind, id: string, opts: { count?: number; note?: string } = {}): HoverInfo | null {
  if (!hasTip(kind, id)) return null;
  return { title: label(kind, id), stats: [], ref: { kind, id, count: opts.count }, note: opts.note, delay: 140 };
}

/** The reference texts of an id with the stat icon codes removed, for the lists' search boxes (`ExtraText`). */
export const searchTextOf = (kind: RefKind) => (id: string): string[] => {
  const ref = refData();
  const e = kind === 'unit' ? refUnit(ref, id) : kind === 'trait' ? refTrait(ref, id) : kind === 'item' ? refItem(ref, id) : refAugment(ref, id);
  return refSearchText(kind, e).map((x) => x.replace(/<[^>]*>|%i:\w+%/g, ' '));
};
