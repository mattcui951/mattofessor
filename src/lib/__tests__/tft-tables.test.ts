import { describe, it, expect } from 'vitest';
import { tftTablesBySet, tftTablesFor } from '../tft-tables';
import type { TftTable } from '../tft-tables';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

describe('tft-tables', () => {
	for (const [setNo, s] of Object.entries(tftTablesBySet)) {
		const tables = [s.shopOdds, s.pool, s.xp, s.gold, s.augments, s.unlockables].filter(
			(t): t is TftTable => !!t
		);

		describe(`set ${setNo}`, () => {
			it('is registered under its own number', () => {
				expect(s.set).toBe(Number(setNo));
				expect(tftTablesFor(s.set)).toBe(s);
			});

			it('has at least one table, each with a dated source', () => {
				expect(tables.length).toBeGreaterThan(0);
				for (const t of tables) {
					expect(t.source.length, t.id).toBeGreaterThan(0);
					for (const src of t.source) {
						expect(src.url, t.id).toMatch(/^https:\/\//);
						expect(src.title, t.id).not.toBe('');
						expect(src.checked, t.id).toMatch(DATE);
					}
				}
			});

			it('uses no em dash', () => {
				expect(JSON.stringify(s)).not.toContain('\u2014');
			});

			it('shop odds rows sum to 100 with increasing levels', () => {
				const t = s.shopOdds;
				if (!t) return;
				let prev = 0;
				for (const row of t.rows) {
					expect(row.level).toBeGreaterThan(prev);
					prev = row.level;
					const sum = t.costs.reduce((a, c) => a + (row.odds[c] ?? 0), 0);
					expect(sum, `level ${row.level}`).toBe(100);
				}
			});

			it('pool costs increase and copies fall as cost rises', () => {
				const t = s.pool;
				if (!t) return;
				for (let i = 1; i < t.rows.length; i++) {
					expect(t.rows[i].cost).toBeGreaterThan(t.rows[i - 1].cost);
					expect(t.rows[i].copiesPerUnit).toBeLessThanOrEqual(t.rows[i - 1].copiesPerUnit);
				}
			});

			it('xp levels are consecutive and end below max level', () => {
				const t = s.xp;
				if (!t) return;
				t.xpToNext.forEach((r, i) => {
					expect(r.level).toBe(i + 1);
					expect(r.xp).toBeGreaterThan(0);
				});
				expect(t.xpToNext[t.xpToNext.length - 1].level).toBe(t.maxLevel - 1);
			});

			it('gold streak tiers increase', () => {
				const t = s.gold;
				if (!t) return;
				for (let i = 1; i < t.streak.length; i++) {
					expect(t.streak[i].minStreak).toBeGreaterThan(t.streak[i - 1].minStreak);
					expect(t.streak[i].gold).toBeGreaterThan(t.streak[i - 1].gold);
				}
			});

			it('augment tier patterns sum to about 100', () => {
				const t = s.augments;
				if (!t) return;
				const sum = t.tierPatterns.reduce((a, p) => a + p.chance, 0);
				expect(Math.abs(sum - 100)).toBeLessThan(0.1);
			});
		});
	}
});
