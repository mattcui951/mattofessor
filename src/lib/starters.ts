/**
 * Hextech ARAM builds from the statistics. An AD fighter always starts with Guardian's Blade (the ARAM-only
 * starter with attack damage, health and ability haste), whatever the statistics' starters say.
 */

/** Guardian's Blade (守护者之刃). */
export const GUARDIANS_BLADE = 3177;

/** Damage stats of an item, as Data Dragon gives them. */
export type Damage = { ad?: number; ap?: number };

/**
 * A fighter (Data Dragon's tag) whose core items give more attack damage than ability power: Bel'Veth
 * and Jax count, Mordekaiser and Gwen do not, whatever the champion's own ratings say.
 */
export function isAdFighter(tags: readonly string[], core: readonly Damage[]): boolean {
  if (!tags.includes('Fighter')) return false;
  const ad = core.reduce((s, i) => s + (i.ad ?? 0), 0);
  const ap = core.reduce((s, i) => s + (i.ap ?? 0), 0);
  return ad > ap;
}

/** The starters to show: Guardian's Blade first for an AD fighter, then the others. */
export function startersFor(starters: readonly number[], adFighter: boolean): number[] {
  if (!adFighter) return [...starters];
  return [GUARDIANS_BLADE, ...starters.filter((id) => id !== GUARDIANS_BLADE)];
}

/**
 * A Hextech ARAM build's starters (the statistics' most picked set), with Guardian's Blade for
 * an AD fighter. `tags` are the champion's, `item` looks up an item's damage stats.
 */
export function aramStarters(
  build: { starters: readonly { value: readonly number[] }[]; items: readonly { value: number }[]; core: number },
  tags: readonly string[],
  item: (id: number) => Damage | undefined,
): number[] {
  const core = build.items.slice(0, build.core).map((i) => item(i.value) ?? {});
  return startersFor(build.starters[0]?.value ?? [], isAdFighter(tags, core));
}

/**
 * A new hand-written build started from what the Builds page shows: the starters (with the blade
 * for an AD fighter), boots then the core items in order, and the next picks as situational.
 */
export function draftFromStats(
  build: {
    starters: readonly { value: readonly number[] }[];
    boots: readonly { value: number }[];
    items: readonly { value: number }[];
    core: number;
  },
  tags: readonly string[],
  item: (id: number) => Damage | undefined,
): { starters: number[]; order: number[]; situational: number[]; note: string; updated: string } {
  return {
    starters: aramStarters(build, tags, item),
    order: [...build.boots.slice(0, 1).map((b) => b.value), ...build.items.slice(0, build.core).map((i) => i.value)],
    situational: build.items.slice(build.core, build.core + 4).map((i) => i.value),
    note: '',
    updated: '',
  };
}
