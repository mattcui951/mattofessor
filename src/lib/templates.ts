/**
 * Build templates ("坦克通用"): a set saved once for many champions. A champion's set that follows
 * one (`BuildSet.template`) changes when the template does; one edited for its champion becomes
 * that champion's own when saved (content.rs checks the same way).
 */
import type { BuildSet, BuildTemplate, Content } from './types';

/** A set without its empty choices and its link, for comparing. */
function plain(s: BuildSet) {
  return {
    name: s.name,
    starters: s.starters,
    boots: s.boots,
    items: s.items.filter((x) => x.length),
    situational: s.situational,
    note: s.note,
  };
}

/** The same name, items and note, whatever template either follows. */
export function sameSet(a: BuildSet, b: BuildSet): boolean {
  return JSON.stringify(plain(a)) === JSON.stringify(plain(b));
}

/** The champions with a set following the template. */
export function linkedChampions(content: Content, id: string): number[] {
  return Object.entries(content.builds)
    .filter(([, b]) => b.sets?.some((s) => s.template === id))
    .map(([c]) => Number(c));
}

/** The template's set, following it. */
export function followSet(tp: BuildTemplate): BuildSet {
  return { ...structuredClone(tp.set), template: tp.id };
}

/** A template's look in a list: its first boots and each step's first choice. */
export function preview(s: BuildSet): number[] {
  return [...s.boots.slice(0, 1), ...s.items.map((x) => x[0]).filter((id) => id !== undefined)];
}
