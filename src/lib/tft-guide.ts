/**
 * Our own TFT comp guides (written by the admin, `content.json` `tftGuides`) and the standard
 * levelling plans shown when a comp has no guide. Pure helpers, unit tested
 * (`__tests__/tft-guide.test.ts`); the editor and the box are in `components/tft/Guide*.svelte`.
 */
import type { LangId } from './locales';
import { LOCALES } from './locales';
import type { LevelPlan, TftComp, TftSet } from './tft';
import { modalStar } from './tft';
import { addItem, emptyBoard, MAX_ITEMS, placeUnit, type Board, type Star } from './tft-tools';
import type { TftDifficulty, TftEarlyBoard, TftGuide, TftPlanAction, TftPlanStep } from './types';

/** The limits the backend applies on save (`src-tauri/src/content.rs`). */
export const GUIDE_LIMITS = { plan: 20, early: 8, units: 10, items: 3, tips: 10, text: 300 } as const;
export const GUIDE_ACTIONS: TftPlanAction[] = ['level', 'roll', 'slowroll', 'hold', 'pivot'];
export const GUIDE_DIFFICULTIES: TftDifficulty[] = ['easy', 'medium', 'hard'];
export const GUIDE_LANGS: LangId[] = LOCALES.map((l) => l.id);

/** "2-1": stage 1 to 9, round 1 to 9 (the backend's rule). */
export const validStage = (s: string): boolean => /^[1-9]-[1-9]$/.test(s.trim());

/** A stage as a sortable number: 2-1 = 21 (stages and rounds are single digits). */
export const stageKey = (s: string): number => (validStage(s) ? Number(s.trim().replace('-', '')) : Infinity);

/** The stages a picker offers: 2-1 to 7-7 (round 1 of a stage is the carousel from stage 2 on). */
export const STAGES: string[] = (() => {
  const out: string[] = [];
  for (let s = 2; s <= 7; s++) for (let r = 1; r <= 7; r++) out.push(`${s}-${r}`);
  return out;
})();

/** Plan steps in time order (a stable sort: steps in one round keep the order they were written in). */
export const sortPlan = <T extends { stage: string }>(plan: T[]): T[] => [...plan].sort((a, b) => stageKey(a.stage) - stageKey(b.stage));

/**
 * What a text in a language is: its own, else English, else any other language's (in the
 * languages' order), else "". A guide is often written in one or two languages only.
 */
export function pickText(map: Record<string, string> | undefined, lang: string): string {
  if (!map) return '';
  const own = map[lang]?.trim();
  if (own) return own;
  const en = map.en?.trim();
  if (en) return en;
  for (const l of GUIDE_LANGS) if (map[l]?.trim()) return map[l].trim();
  return '';
}

/** Same for lists (tips): the first language that has any. */
export function pickList(map: Record<string, string[]> | undefined, lang: string): string[] {
  if (!map) return [];
  const has = (l: string) => (map[l] ?? []).some((x) => x.trim());
  const l = has(lang) ? lang : has('en') ? 'en' : GUIDE_LANGS.find(has);
  return l ? map[l].map((x) => x.trim()).filter(Boolean) : [];
}

/** Which language `pickText` / `pickList` took, to say so when it is not the UI's own. */
export function pickedLang(map: Record<string, string | string[]> | undefined, lang: string): string | null {
  if (!map) return null;
  const has = (l: string) => (Array.isArray(map[l]) ? (map[l] as string[]).some((x) => x.trim()) : Boolean((map[l] as string | undefined)?.trim()));
  return has(lang) ? lang : has('en') ? 'en' : (GUIDE_LANGS.find(has) ?? null);
}

/** A guide written for another patch than the data on screen. */
export const guideIsOld = (guide: Pick<TftGuide, 'patch'>, dataPatch: string): boolean => Boolean(guide.patch) && Boolean(dataPatch) && guide.patch !== dataPatch;

/** The comp id's carry and main trait ("DA_Kobuko19~DA_GlitterBomb19.5+DA_X.4"), or null for another shape. */
export function idParts(id: string): { carry: string; trait: string } | null {
  const [carry, rest] = id.split('~');
  const trait = rest?.split('+')[0]?.replace(/\.\d+$/, '');
  return carry && trait ? { carry, trait } : null;
}

/**
 * A guide of another comp id with this comp's carry and main trait: the id changes between
 * patches (the trait counts), the comp is the same. Not offered when the guide's own comp is
 * still in the data, or when this comp has a guide. The newest-written guide wins a tie.
 */
export function movableGuide(guides: Record<string, TftGuide> | undefined, compId: string, presentIds: Iterable<string>): string | null {
  if (!guides || guides[compId]) return null;
  const me = idParts(compId);
  if (!me) return null;
  const present = new Set(presentIds);
  const hits = Object.entries(guides).filter(([id]) => {
    if (id === compId || present.has(id)) return false;
    const p = idParts(id);
    return p && p.carry === me.carry && p.trait === me.trait;
  });
  hits.sort((a, b) => (b[1].updated ?? '').localeCompare(a[1].updated ?? ''));
  return hits[0]?.[0] ?? null;
}

// ---- standard levelling plans ----------------------------------------------------------

export type TemplateKind = 'reroll5' | 'reroll6' | 'reroll7' | 'fast8' | 'fast9';
export type TemplateStep = { stage: string; action: TftPlanAction; level?: number; /** An i18n key of the step's note. */ note?: string };

/**
 * The template for a comp's measured plan (`levelPlan`): a reroll at level 5, 6 or 7 (a 1, 2 or
 * 3-cost carry), fast 8, fast 9; a plain "level N" comp rolls at that level (5 or lower = 5, 7 or
 * higher = 7). No plan, no template.
 */
export function templateKind(plan: LevelPlan | null): TemplateKind | null {
  if (!plan) return null;
  if (plan.kind === 'fast8') return 'fast8';
  if (plan.kind === 'fast9') return 'fast9';
  return plan.level <= 5 ? 'reroll5' : plan.level === 6 ? 'reroll6' : 'reroll7';
}

/**
 * Standard levelling for each kind of comp: general TFT knowledge, not measured and not specific
 * to a comp. Checked 2026-12-13 against these public guides (the timings agree to within a round,
 * the wording is ours): bunnymuffins.lol/tft-leveling-guide (standard: level 4 at 2-1, 5 at 2-5,
 * 6 at 3-1/3-2, 7 at 3-5/4-1, 8 at 4-2, 9 at 5-2; 2-cost reroll: 6 at 3-2, 7 by 4-5, 8 by 5-2;
 * 3-cost reroll: 7 at 3-5 with an economy augment or 4-1 to stabilise; 1-cost reroll: no
 * levelling before the 1-cost is 3-star, roll to about 32 gold around 3-1 and hard at 3-5);
 * tacter.com TFT leveling guide (2-cost: slow roll at level 6 around 3-2 and 3-5 with 50+ gold;
 * fast 8 instead when upgrades and health allow); mobalytics.gg standard leveling and reroll
 * guides (3-2 is the second augment spike: roll for upgrades or level toward 9). Set 19's XP curve
 * (`tft-tables/set19.ts` `xp`: 6, 10, 20, 36, 60, 68, 68 to the next level from level 3) gives the
 * same timings (level 4 at 2-1 by passive XP, the rest by buying XP at 4 gold for 4 XP), so no
 * adjustment was needed. Re-check when a set changes the XP curve or the augment rounds.
 */
export const TEMPLATES: Record<TemplateKind, TemplateStep[]> = {
  reroll5: [
    { stage: '2-1', action: 'hold', note: 'tft.g.gn.noLevel' },
    { stage: '2-5', action: 'level', level: 5 },
    { stage: '3-1', action: 'slowroll', note: 'tft.g.gn.slow32' },
    { stage: '3-5', action: 'roll', note: 'tft.g.gn.rollHard' },
    { stage: '4-1', action: 'level', level: 6, note: 'tft.g.gn.ifMissed' },
  ],
  reroll6: [
    { stage: '2-1', action: 'level', level: 4, note: 'tft.g.gn.ifStrong' },
    { stage: '2-5', action: 'level', level: 5, note: 'tft.g.gn.ifStrong' },
    { stage: '3-2', action: 'level', level: 6 },
    { stage: '3-2', action: 'slowroll', note: 'tft.g.gn.slow50' },
    { stage: '4-5', action: 'level', level: 7, note: 'tft.g.gn.ifStable' },
    { stage: '5-2', action: 'level', level: 8, note: 'tft.g.gn.ifStable' },
  ],
  reroll7: [
    { stage: '2-1', action: 'level', level: 4, note: 'tft.g.gn.ifStrong' },
    { stage: '2-5', action: 'level', level: 5, note: 'tft.g.gn.ifStrong' },
    { stage: '3-2', action: 'level', level: 6 },
    { stage: '3-5', action: 'level', level: 7, note: 'tft.g.gn.econAug' },
    { stage: '4-1', action: 'slowroll', note: 'tft.g.gn.slow50' },
    { stage: '5-2', action: 'level', level: 8, note: 'tft.g.gn.ifStable' },
  ],
  fast8: [
    { stage: '2-1', action: 'level', level: 4 },
    { stage: '2-5', action: 'level', level: 5 },
    { stage: '3-2', action: 'level', level: 6 },
    { stage: '3-5', action: 'level', level: 7, note: 'tft.g.gn.gold30' },
    { stage: '4-2', action: 'level', level: 8 },
    { stage: '4-2', action: 'roll', note: 'tft.g.gn.rollDown' },
  ],
  fast9: [
    { stage: '2-1', action: 'level', level: 4 },
    { stage: '2-5', action: 'level', level: 5 },
    { stage: '3-2', action: 'level', level: 6 },
    { stage: '3-5', action: 'level', level: 7, note: 'tft.g.gn.gold30' },
    { stage: '4-2', action: 'level', level: 8, note: 'tft.g.gn.stabilise' },
    { stage: '5-2', action: 'level', level: 9 },
    { stage: '5-2', action: 'roll', note: 'tft.g.gn.rollDown' },
  ],
};

/**
 * A template as guide plan steps for the editor, notes in every language `text` has a string for
 * (`text(key, lang)`; '' = none), so the written copy starts complete.
 */
export function planFromTemplate(kind: TemplateKind, text: (key: string, lang: LangId) => string): TftPlanStep[] {
  return TEMPLATES[kind].map((s) => {
    const note: Record<string, string> = {};
    if (s.note) for (const l of GUIDE_LANGS) if (text(s.note, l)) note[l] = text(s.note, l);
    return { stage: s.stage, action: s.action, level: s.action === 'level' ? (s.level ?? null) : null, note };
  });
}

// ---- early boards ------------------------------------------------------------------------

/** The stage each player level is usually reached at (`levels 4 to 7` of the measured boards). */
export const LEVEL_STAGE: Record<number, string> = { 4: '2-1', 5: '2-5', 6: '3-2', 7: '4-1' };

/**
 * Early boards from the comp's measured boards at levels 4 to 7: the most common board at each
 * level, the carry holding its carry build and an assist unit its items.
 */
export function earlyFromMeasured(comp: Pick<TftComp, 'transitions' | 'carry' | 'builds'>): TftEarlyBoard[] {
  const build = comp.builds[0];
  const out: TftEarlyBoard[] = [];
  for (const level of [4, 5, 6, 7]) {
    const units = comp.transitions?.find((x) => x.level === level)?.boards[0]?.units;
    if (!units?.length) continue;
    const list = [...new Set(units)].slice(0, GUIDE_LIMITS.units);
    const items: Record<string, string[]> = {};
    if (build?.carryItems.length && list.includes(comp.carry)) items[comp.carry] = build.carryItems.slice(0, MAX_ITEMS);
    if (build?.assist && list.includes(build.assist.unit) && build.assist.items.length) items[build.assist.unit] = build.assist.items.slice(0, MAX_ITEMS);
    out.push({ stage: LEVEL_STAGE[level], units: list, items });
  }
  return out;
}

/** An early board as a Team Builder board: units on the first free hexes, items on their units. */
export function boardFromEarly(b: TftEarlyBoard, set: number, starOf: (unit: string) => number = () => 1): Board {
  let board = emptyBoard(set);
  for (const unit of b.units) {
    const next = placeUnit(board, unit);
    if (next) board = next;
  }
  board = { ...board, units: board.units.map((u) => ({ ...u, star: (starOf(u.unit) === 2 || starOf(u.unit) === 3 ? starOf(u.unit) : 1) as Star })) };
  for (const u of board.units) for (const it of b.items[u.unit] ?? []) board = addItem(board, u.row, u.col, it) ?? board;
  return board;
}

/** Star level of a unit in the comp's measured boards, for `boardFromEarly`. */
export const starFromComp = (comp: Pick<TftComp, 'keyUnits'>) => (unit: string) => modalStar(comp.keyUnits.find((k) => k.unit === unit)?.stars);

// ---- the editor's draft ------------------------------------------------------------------

export const emptyGuide = (patch: string): TftGuide => ({ patch, updated: '', difficulty: null, plan: [], early: [], tips: {}, name: {} });

/**
 * A draft as what is saved: only what the backend keeps (valid stages and actions, limits, texts
 * in known languages, items on units that are on the board), plan and boards in time order. The
 * backend cleans again; this keeps what the editor shows equal to what comes back.
 */
export function cleanGuide(g: TftGuide): TftGuide {
  const text = (s: string) => s.trim().slice(0, GUIDE_LIMITS.text);
  const texts = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).filter(([k]) => GUIDE_LANGS.includes(k as LangId)).map(([k, v]) => [k, text(v)]).filter(([, v]) => v));
  const plan = sortPlan(
    g.plan
      .filter((s) => validStage(s.stage) && GUIDE_ACTIONS.includes(s.action))
      .map((s) => ({ stage: s.stage.trim(), action: s.action, level: s.action === 'level' && s.level && s.level >= 1 && s.level <= 11 ? s.level : null, note: texts(s.note ?? {}) })),
  ).slice(0, GUIDE_LIMITS.plan);
  const early = sortPlan(
    g.early
      .filter((b) => validStage(b.stage) && b.units.length)
      .map((b) => {
        const units = [...new Set(b.units)].slice(0, GUIDE_LIMITS.units);
        const items = Object.fromEntries(units.map((u) => [u, (b.items[u] ?? []).slice(0, GUIDE_LIMITS.items)] as const).filter(([, v]) => v.length));
        return { stage: b.stage.trim(), units, items };
      }),
  ).slice(0, GUIDE_LIMITS.early);
  const tips = Object.fromEntries(
    Object.entries(g.tips)
      .filter(([k]) => GUIDE_LANGS.includes(k as LangId))
      .map(([k, v]) => [k, v.map(text).filter(Boolean).slice(0, GUIDE_LIMITS.tips)] as const)
      .filter(([, v]) => v.length),
  );
  return { patch: g.patch, updated: g.updated, difficulty: g.difficulty && GUIDE_DIFFICULTIES.includes(g.difficulty) ? g.difficulty : null, plan, early, tips, name: texts(g.name) };
}

/** A guide with nothing in it (the backend removes it on save). */
export const guideIsEmpty = (g: TftGuide): boolean => !g.difficulty && !g.plan.length && !g.early.length && !Object.keys(g.tips).length && !Object.keys(g.name).length;

/** Moves a plan step up (-1) or down (1); a step does not cross a later stage, so the order stays in time. */
export function moveStep<T extends { stage: string }>(plan: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= plan.length || stageKey(plan[i].stage) !== stageKey(plan[j].stage)) return plan;
  const out = [...plan];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export type { TftSet };
