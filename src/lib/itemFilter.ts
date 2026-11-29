/**
 * Finding items in the build editor, like the game's shop: stat filters (Data Dragon's item tags,
 * with the game's own stat icons in `public/stats/`) and a search that also knows nicknames and
 * pinyin (`colloq`), stat names ("魔抗") and the word for boots ("鞋").
 */
import type { Item } from './types';

/** The shop's stat filters, in its order: a key (`stat.<key>` names it), the tags it covers, its icon. */
export const STATS = [
  { key: 'ad', tags: ['Damage'], icon: 'scalead' },
  { key: 'crit', tags: ['CriticalStrike'], icon: 'scalecrit' },
  { key: 'as', tags: ['AttackSpeed'], icon: 'scaleas' },
  { key: 'onHit', tags: ['OnHit'], icon: 'onhit' },
  { key: 'armorPen', tags: ['ArmorPenetration'], icon: 'scaleapen' },
  { key: 'ap', tags: ['SpellDamage'], icon: 'scaleap' },
  { key: 'magicPen', tags: ['MagicPenetration'], icon: 'scalempen' },
  { key: 'mana', tags: ['Mana', 'ManaRegen'], icon: 'scalemana' },
  { key: 'health', tags: ['Health', 'HealthRegen'], icon: 'scalehealth' },
  { key: 'armor', tags: ['Armor'], icon: 'scalearmor' },
  { key: 'mr', tags: ['SpellBlock', 'MagicResist'], icon: 'scalemr' },
  { key: 'haste', tags: ['AbilityHaste', 'CooldownReduction'], icon: 'scaleah' },
  { key: 'ms', tags: ['NonbootsMovement'], icon: 'scalems' },
  { key: 'lifeSteal', tags: ['LifeSteal'], icon: 'scalels' },
  { key: 'omnivamp', tags: ['SpellVamp'], icon: 'scalesv' },
  { key: 'tenacity', tags: ['Tenacity'], icon: 'scaletenacity' },
] as const;
export type StatKey = (typeof STATS)[number]['key'];

type Findable = Pick<Item, 'name' | 'boots'> & Partial<Pick<Item, 'tags' | 'colloq'>> & { id: number };

export const isBootsItem = (it: Findable) => it.boots || Boolean(it.tags?.includes('Boots'));

export function hasStat(it: Findable, key: StatKey): boolean {
  const s = STATS.find((x) => x.key === key);
  return Boolean(s && it.tags?.some((t) => (s.tags as readonly string[]).includes(t)));
}

/** Words of a search, lower case. */
export const terms = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/**
 * How well an item matches a search, lower is better, null for no match. Each word must match:
 * the name (0 at its start, 1 inside), another name (2), or a stat or boots by its name in the
 * app's language (3). `statName` names a stat key, `bootsName` the boots.
 */
export function rank(it: Findable, words: string[], statName: (key: StatKey) => string, bootsName: string): number | null {
  if (!words.length) return 0;
  const name = it.name.toLowerCase();
  const other = (it.colloq ?? '').toLowerCase().split(';').filter(Boolean);
  let worst = 0;
  for (const w of words) {
    let r: number | null = null;
    if (name.startsWith(w)) r = 0;
    else if (name.includes(w)) r = 1;
    else if (String(it.id) === w || other.some((o) => o.includes(w))) r = 2;
    else if ((isBootsItem(it) && bootsName.toLowerCase().includes(w)) || STATS.some((s) => hasStat(it, s.key) && statName(s.key).toLowerCase().includes(w))) r = 3;
    if (r === null) return null;
    worst = Math.max(worst, r);
  }
  return worst;
}
