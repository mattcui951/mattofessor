import type { TftTable } from './types';

/**
 * Which numbers of a table are less certain, for the Tables page to mark. Decided from what the
 * table's own `note` says about its sources: a table with one source, or numbers the note says come
 * from one page only, are flagged; `fields` names the exact figures where the note does.
 */
export type Uncertainty = { table: boolean; fields: string[] };

export function uncertaintyOf(t: TftTable): Uncertainty {
  const single = t.source.length < 2;
  switch (t.id) {
    case 'xp':
      return { table: single, fields: ['buyXp', 'passiveXp'] };
    case 'gold':
      return { table: true, fields: ['streak', 'earlyIncome'] };
    case 'augments':
      return { table: true, fields: ['rounds'] };
    case 'pool':
      return { table: false, fields: ['baseUnits', 'unlockableUnits', 'copies'] };
    default:
      return { table: single, fields: [] };
  }
}
