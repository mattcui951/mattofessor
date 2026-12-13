/**
 * The pinned TFT comp: a self-contained snapshot of one comp, built when the player pins it and
 * shown on the in-game card (`overlay/TftCard.svelte`). It is a static reference chosen BEFORE
 * the game: nothing here reads a TFT game, there are no augments, and no advice that reacts to
 * the game. Pure and unit tested (`__tests__/tft-pin.test.ts`); the backend keeps the value
 * (`tft_pin_get` / `tft_pin_set`) and copies it when a game starts, state is in `tft-pin.svelte.ts`.
 *
 * The snapshot holds ids and the text that depends on the language at pin time (the comp's name,
 * plan notes, tips); the card resolves icons and item, unit and trait names from the ids as the
 * Comps screen does, at `ddVersion`.
 */
import type { NameOf, TftComp, TftSet, TftTrait } from './tft';
import { compName, levelPlan, modalStar } from './tft';
import { earlyFromMeasured, pickList, pickText, sortPlan, TEMPLATES, templateKind } from './tft-guide';
import type { TftEarlyBoard, TftGuide, TftPlanAction } from './types';

export const PIN_VERSION = 1;
/** The backend refuses a pin over 64 KB; a real one is a few KB. */
export const PIN_BYTES_MAX = 64 * 1024;
export const PIN_BYTES_TARGET = 20 * 1024;

export type PinUnit = { unit: string; core: boolean; carry: boolean; assist: boolean; stars: number; items: string[] };
export type PinStep = { stage: string; action: TftPlanAction; level: number | null; note: string };
export type PinRecipe = { item: string; parts: [string, string] | null };
export type PinEarly = { stage: string; units: string[]; items: Record<string, string[]> };
export type TftPin = {
  v: typeof PIN_VERSION;
  /** RFC 3339. */
  pinnedAt: string;
  patch: string;
  region: string;
  tier: string;
  /** Data Dragon version the ids are drawn at (icons). */
  ddVersion: string;
  compId: string;
  /** The comp's name as the Comps screen showed it, in the language at pin time. */
  name: string;
  carry: string;
  traits: TftTrait[];
  board: PinUnit[];
  components: { list: { id: string; count: number; core: boolean }[]; recipes: PinRecipe[] };
  /** Where the plan comes from: our written guide, or the standard plan for this kind of comp. */
  plan: 'guide' | 'standard' | 'none';
  levels: PinStep[];
  early: PinEarly[];
  /** The most common positioning board (row 1 = front), none when the data has no positions. */
  position: { unit: string; row: number; col: number }[] | null;
  tips: string[];
};

export type PinInput = {
  comp: TftComp;
  patch: string;
  region: string;
  tier: string;
  ddVersion: string;
  /** UI language id at pin time. */
  lang: string;
  nameOf: NameOf;
  costOf: (unit: string) => number;
  /** A UI string by key, in the UI language (the standard plan's notes). */
  text: (key: string) => string;
  guide?: TftGuide;
  /** The patch's set file, for item recipes; without it the recipes are left out. */
  set?: Pick<TftSet, 'items'> | null;
  now?: Date;
};

const MAX_ITEMS = 3;
const MAX_UNITS = 12;
const MAX_EARLY = 3;
const MAX_TIPS = 5;
const MAX_STEPS = 20;
const MAX_NOTE = 300;

const clip = (s: string) => s.trim().slice(0, MAX_NOTE);

/** The comp's top build as a board: core units, then flex units; carry and assist marked, stars and items filled. */
function boardOf(comp: TftComp): PinUnit[] {
  const build = comp.builds[0];
  const units = build ? [...build.core.map((unit) => ({ unit, core: true })), ...build.flex.map((unit) => ({ unit, core: false }))] : comp.keyUnits.map((k) => ({ unit: k.unit, core: true }));
  const seen = new Set<string>();
  const out: PinUnit[] = [];
  for (const { unit, core } of units) {
    if (seen.has(unit)) continue;
    seen.add(unit);
    const carry = unit === comp.carry;
    const assist = !carry && build?.assist?.unit === unit;
    const fallback = comp.unitItems.find((u) => u.unit === unit)?.items.map((i) => i.id) ?? [];
    const items = carry && build?.carryItems.length ? build.carryItems : assist && build?.assist?.items.length ? build.assist.items : fallback;
    out.push({ unit, core, carry, assist, stars: modalStar(comp.keyUnits.find((k) => k.unit === unit)?.stars), items: items.slice(0, MAX_ITEMS) });
    if (out.length >= MAX_UNITS) break;
  }
  return out;
}

/** The plan to show: the guide's stage plan in the user's language, else the standard one measured data picks. */
function stepsOf(i: PinInput): { plan: TftPin['plan']; levels: PinStep[] } {
  if (i.guide?.plan.length) {
    const levels = sortPlan(i.guide.plan).map((s) => ({ stage: s.stage, action: s.action, level: s.action === 'level' ? (s.level ?? null) : null, note: clip(pickText(s.note, i.lang)) }));
    return { plan: 'guide', levels: levels.slice(0, MAX_STEPS) };
  }
  const kind = templateKind(levelPlan(i.comp, i.costOf));
  if (!kind) return { plan: 'none', levels: [] };
  return { plan: 'standard', levels: TEMPLATES[kind].map((s) => ({ stage: s.stage, action: s.action, level: s.action === 'level' ? (s.level ?? null) : null, note: s.note ? clip(i.text(s.note)) : '' })) };
}

function earlyOf(i: PinInput): PinEarly[] {
  const boards: TftEarlyBoard[] = i.guide?.early.length ? sortPlan(i.guide.early) : earlyFromMeasured(i.comp);
  return boards.slice(0, MAX_EARLY).map((b) => ({
    stage: b.stage,
    units: b.units.slice(0, 10),
    items: Object.fromEntries(Object.entries(b.items).filter(([u, it]) => b.units.includes(u) && it.length).map(([u, it]) => [u, it.slice(0, MAX_ITEMS)])),
  }));
}

/** The most played positioning board (largest share). */
function positionOf(comp: TftComp): TftPin['position'] {
  const boards = comp.positions?.boards?.filter((b) => b.hexes.length);
  if (!boards?.length) return null;
  const best = boards.reduce((a, b) => (b.share > a.share ? b : a));
  return best.hexes.map((h) => ({ unit: h.unit, row: h.row, col: h.col }));
}

/**
 * Freezes a comp as a pin: what the Comps screen shows for it now, in the user's language, with
 * nothing left to look up later but icons and names (from ids). Never includes augments.
 */
export function pinFromComp(i: PinInput): TftPin {
  const board = boardOf(i.comp);
  const build = i.comp.builds[0];
  const completed = [...new Set(board.flatMap((u) => u.items))];
  const recipeOf = (id: string): [string, string] | null => i.set?.items.find((x) => x.item === id)?.recipe ?? null;
  const custom = pickText(i.guide?.name, i.lang);
  const { plan, levels } = stepsOf(i);
  return {
    v: PIN_VERSION,
    pinnedAt: (i.now ?? new Date()).toISOString(),
    patch: i.patch,
    region: i.region,
    tier: i.tier,
    ddVersion: i.ddVersion,
    compId: i.comp.id,
    name: custom || compName(i.comp, i.nameOf),
    carry: i.comp.carry,
    traits: i.comp.traits.map((t) => ({ id: t.id, count: t.count, breakpoint: t.breakpoint, step: t.step, steps: t.steps })),
    board,
    components: { list: (build?.components.list ?? []).map((c) => ({ id: c.id, count: c.count, core: c.core })), recipes: completed.map((item) => ({ item, parts: recipeOf(item) })) },
    plan,
    levels,
    early: earlyOf(i),
    position: positionOf(i.comp),
    tips: pickList(i.guide?.tips, i.lang).map(clip).slice(0, MAX_TIPS),
  };
}

/** Whether a stored value is a pin this app can draw (format 1 with the parts the card reads). */
export function isPin(v: unknown): v is TftPin {
  const p = v as Partial<TftPin> | null;
  return Boolean(p && typeof p === 'object' && p.v === PIN_VERSION && typeof p.compId === 'string' && typeof p.name === 'string' && Array.isArray(p.board) && Array.isArray(p.levels) && p.components && Array.isArray(p.components.list));
}

/** Serialized size in bytes. */
export const pinBytes = (p: TftPin): number => new TextEncoder().encode(JSON.stringify(p)).length;
