/**
 * A champion's hand-written Hextech ARAM builds as sets (lethality, crit, tank...): each with its
 * starters, boots to choose from, the items in buying order (each step a few choices, best first)
 * and situational items. Builds written before sets existed read as one unnamed set.
 */
import type { BuildSet, MayhemBuild } from './types';

/** Styles the app names in every language (`buildStyle.<key>`); a set's `name` is `@<key>`. */
export const STYLES = ['lethality', 'critLethality', 'crit', 'onHit', 'ap', 'burstAp', 'dpsAp', 'tank', 'bruiser', 'support'] as const;
export type Style = (typeof STYLES)[number];

/** How many item steps a new set shows. */
export const STEPS = 5;

/** A set's name to show: a style in the app's language, else the admin's words, else `untitled`. */
export function setName(name: string, t: (key: string) => string, untitled: string): string {
  const style = name.startsWith('@') ? name.slice(1) : '';
  if ((STYLES as readonly string[]).includes(style)) return t(`buildStyle.${style}`);
  return name.trim() || untitled;
}

export function emptySet(name = ''): BuildSet {
  return { name, starters: [], boots: [], items: Array.from({ length: STEPS }, () => []), situational: [], note: '' };
}

/** A build's sets: its own, or one made from a build written before sets (boots split out). */
export function setsOf(build: MayhemBuild, isBoots: (id: number) => boolean): BuildSet[] {
  if (build.sets?.length) return build.sets;
  return [
    {
      name: '',
      starters: [...build.starters],
      boots: build.order.filter(isBoots),
      items: build.order.filter((id) => !isBoots(id)).map((id) => [id]),
      situational: [...build.situational],
      note: build.note,
    },
  ];
}

/** The core line of a set's note: each step's choices, "A / B › C". */
export function coreLine(set: BuildSet, name: (id: number) => string): string {
  return set.items
    .map((slot) => slot.map(name).filter(Boolean).join(' / '))
    .filter(Boolean)
    .join(' › ');
}
