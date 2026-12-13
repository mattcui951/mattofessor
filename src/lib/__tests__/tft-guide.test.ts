import { describe, expect, it } from 'vitest';
import { cleanGuide, earlyFromMeasured, emptyGuide, guideIsEmpty, guideIsOld, idParts, moveStep, movableGuide, pickList, pickText, planFromTemplate, sortPlan, stageKey, TEMPLATES, templateKind, validStage } from '../tft-guide';
import type { TftGuide } from '../types';

const guide = (over: Partial<TftGuide> = {}): TftGuide => ({ ...emptyGuide('16.24'), ...over });

describe('templateKind', () => {
  it('maps the measured plan to a template', () => {
    expect(templateKind(null)).toBeNull();
    expect(templateKind({ kind: 'reroll', level: 5 })).toBe('reroll5');
    expect(templateKind({ kind: 'reroll', level: 6 })).toBe('reroll6');
    expect(templateKind({ kind: 'reroll', level: 7 })).toBe('reroll7');
    expect(templateKind({ kind: 'fast8', level: 8 })).toBe('fast8');
    expect(templateKind({ kind: 'fast9', level: 9 })).toBe('fast9');
    expect(templateKind({ kind: 'fast9', level: 10 })).toBe('fast9');
  });
  it('rolls a plain low-level comp at its level', () => {
    expect(templateKind({ kind: 'level', level: 4 })).toBe('reroll5');
    expect(templateKind({ kind: 'level', level: 6 })).toBe('reroll6');
    expect(templateKind({ kind: 'level', level: 7 })).toBe('reroll7');
  });
  it('has templates in time order with valid stages', () => {
    for (const steps of Object.values(TEMPLATES)) {
      expect(steps.every((s) => validStage(s.stage))).toBe(true);
      expect(sortPlan(steps).map((s) => s.stage)).toEqual(steps.map((s) => s.stage));
    }
  });
});

describe('plan sorting and validation', () => {
  it('validates stages', () => {
    expect(validStage('2-1')).toBe(true);
    expect(validStage(' 4-5 ')).toBe(true);
    for (const bad of ['', '2', '2-', '0-1', '2-0', '10-1', 'a-b']) expect(validStage(bad)).toBe(false);
  });
  it('sorts in time, keeping the order inside a round', () => {
    expect(stageKey('3-2')).toBeLessThan(stageKey('4-1'));
    const out = sortPlan([{ stage: '4-1', n: 1 }, { stage: '2-5', n: 2 }, { stage: '4-1', n: 3 }, { stage: '3-2', n: 4 }]);
    expect(out.map((s) => s.n)).toEqual([2, 4, 1, 3]);
  });
  it('moves a step only within its round', () => {
    const plan = [{ stage: '2-1' }, { stage: '3-2' }, { stage: '3-2' }];
    expect(moveStep(plan, 0, 1)).toBe(plan);
    expect(moveStep(plan, 1, 1)).toEqual(plan);
    const a = [{ stage: '3-2', n: 1 }, { stage: '3-2', n: 2 }];
    expect(moveStep(a, 0, 1).map((s) => s.n)).toEqual([2, 1]);
    expect(moveStep(a, 0, -1)).toBe(a);
  });
  it('cleans a draft like the backend', () => {
    const g = cleanGuide(
      guide({
        difficulty: 'brutal' as never,
        plan: [
          { stage: '4-1', action: 'roll', level: 8, note: { en: ' go ', xx: 'bad' } },
          { stage: '9', action: 'hold', note: {} },
          { stage: '2-1', action: 'level', level: 99, note: {} },
          { stage: '2-1', action: 'fly' as never, note: {} },
        ],
        early: [{ stage: '2-5', units: ['A', 'A', 'B'], items: { A: ['i1', 'i2', 'i3', 'i4'], C: ['x'], B: [] } }, { stage: '2-5', units: [], items: {} }],
        tips: { en: [' a ', ''], zz: ['no'] },
      }),
    );
    expect(g.difficulty).toBeNull();
    expect(g.plan.map((s) => [s.stage, s.level])).toEqual([['2-1', null], ['4-1', null]]);
    expect(g.plan[1].note).toEqual({ en: 'go' });
    expect(g.early).toEqual([{ stage: '2-5', units: ['A', 'B'], items: { A: ['i1', 'i2', 'i3'] } }]);
    expect(g.tips).toEqual({ en: ['a'] });
    expect(guideIsEmpty(cleanGuide(guide()))).toBe(true);
  });
});

describe('language fallback', () => {
  it('uses its own, then English, then any language in order', () => {
    expect(pickText({ en: 'a', ja: 'b' }, 'ja')).toBe('b');
    expect(pickText({ en: 'a' }, 'ja')).toBe('a');
    expect(pickText({ zh: 'z', ru: 'r' }, 'ja')).toBe('z');
    expect(pickText({ en: '  ', fr: 'f' }, 'ja')).toBe('f');
    expect(pickText({}, 'en')).toBe('');
    expect(pickText(undefined, 'en')).toBe('');
  });
  it('does the same for tip lists', () => {
    expect(pickList({ en: ['a'], ja: ['b', ' '] }, 'ja')).toEqual(['b']);
    expect(pickList({ en: ['a'], ja: [] }, 'ja')).toEqual(['a']);
    expect(pickList({ ko: ['k'] }, 'ru')).toEqual(['k']);
    expect(pickList({}, 'ru')).toEqual([]);
  });
});

describe('moved comp ids', () => {
  const A = 'DA_Nasus19~DA_Bodyguard19.6+DA_KDA19.5';
  it('reads the carry and main trait of an id', () => {
    expect(idParts(A)).toEqual({ carry: 'DA_Nasus19', trait: 'DA_Bodyguard19' });
    expect(idParts('nothing')).toBeNull();
  });
  it('offers a guide of the same carry and main trait under another id', () => {
    const guides = { 'DA_Nasus19~DA_Bodyguard19.5+DA_KDA19.5': guide(), 'DA_Jax19~DA_Bodyguard19.6+DA_KDA19.5': guide() };
    expect(movableGuide(guides, A, [A])).toBe('DA_Nasus19~DA_Bodyguard19.5+DA_KDA19.5');
  });
  it('does not when the comp has a guide, or the old comp is still listed', () => {
    const old = 'DA_Nasus19~DA_Bodyguard19.5+DA_KDA19.5';
    expect(movableGuide({ [old]: guide(), [A]: guide() }, A, [A])).toBeNull();
    expect(movableGuide({ [old]: guide() }, A, [A, old])).toBeNull();
    expect(movableGuide(undefined, A, [])).toBeNull();
  });
  it('takes the newest of several', () => {
    const g = { 'DA_Nasus19~DA_Bodyguard19.4': guide({ updated: '2026-01-01' }), 'DA_Nasus19~DA_Bodyguard19.5': guide({ updated: '2026-06-01' }) };
    expect(movableGuide(g, A, [A])).toBe('DA_Nasus19~DA_Bodyguard19.5');
  });
});

describe('patch and templates', () => {
  it('flags a guide for another patch', () => {
    expect(guideIsOld({ patch: '16.23' }, '16.24')).toBe(true);
    expect(guideIsOld({ patch: '16.24' }, '16.24')).toBe(false);
    expect(guideIsOld({ patch: '' }, '16.24')).toBe(false);
  });
  it('fills a plan from a template with the notes that have text', () => {
    const plan = planFromTemplate('fast8', (k, l) => (l === 'en' || l === 'ja' ? `${k}:${l}` : ''));
    expect(plan.length).toBe(TEMPLATES.fast8.length);
    const withNote = plan.find((s) => Object.keys(s.note).length);
    expect(Object.keys(withNote!.note).sort()).toEqual(['en', 'ja']);
    expect(plan.filter((s) => s.action === 'level').every((s) => s.level)).toBe(true);
    expect(plan.filter((s) => s.action !== 'level').every((s) => s.level === null)).toBe(true);
  });
  it('fills early boards from the measured boards at levels 4 to 7', () => {
    const comp = {
      carry: 'C',
      builds: [{ carryItems: ['i1', 'i2'], assist: { unit: 'B', items: ['j1'] } }],
      transitions: [
        { level: 3, boards: [{ units: ['X'] }] },
        { level: 4, boards: [{ units: ['C', 'B', 'D'] }] },
        { level: 6, boards: [{ units: ['C', 'C', 'D'] }] },
        { level: 7, boards: [] },
      ],
    } as never;
    const e = earlyFromMeasured(comp);
    expect(e.map((b) => b.stage)).toEqual(['2-1', '3-2']);
    expect(e[0].items).toEqual({ C: ['i1', 'i2'], B: ['j1'] });
    expect(e[1].units).toEqual(['C', 'D']);
  });
});
