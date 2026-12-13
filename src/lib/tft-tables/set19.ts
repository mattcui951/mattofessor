import type { TableSource, TftSetTables } from './types';

const CHECKED = '2026-12-12';

const riot191: TableSource = {
	url: 'https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/teamfight-tactics-patch-19-1/',
	title: 'Teamfight Tactics patch 19.1 notes (Riot)',
	checked: CHECKED,
	patch: '19.1'
};
const lbb: TableSource = {
	url: 'https://www.littlebuddybot.com/en/system-tables/',
	title: 'Little Buddy Bot - System tables, Set 19',
	checked: CHECKED,
	patch: '19.1c'
};
const academy: TableSource = {
	url: 'https://tftacademy.com/tools/tables',
	title: 'TFTAcademy - Set 19 Tables (cross-check)',
	checked: CHECKED
};
const flow: TableSource = {
	url: 'https://tftflow.com/tables/set19/shop-odds-pool-size-xp-table',
	title: 'TFT Flow - Shop Odds, Pool Size and XP Table, Set 19 (cross-check)',
	checked: CHECKED,
	patch: '19.1'
};
const lolWikiGold: TableSource = {
	url: 'https://wiki.leagueoflegends.com/en-us/TFT:Gold',
	title: 'League of Legends Wiki - TFT:Gold',
	checked: CHECKED
};
const lolWikiXp: TableSource = {
	url: 'https://wiki.leagueoflegends.com/en-us/TFT:Experience',
	title: 'League of Legends Wiki - TFT:Experience',
	checked: CHECKED
};

export const set19: TftSetTables = {
	set: 19,
	name: 'Prismatic Tour',
	patch: '19.1c',
	shopOdds: {
		id: 'shopOdds',
		source: [lbb, academy, flow],
		note: 'No 6-cost or 7-cost column: the 7-cost units are unlock-only and never roll from level odds. Levels 1-2 are 100% 1-cost.',
		costs: [1, 2, 3, 4, 5],
		rows: [
			{ level: 1, odds: { 1: 100, 2: 0, 3: 0, 4: 0, 5: 0 } },
			{ level: 2, odds: { 1: 100, 2: 0, 3: 0, 4: 0, 5: 0 } },
			{ level: 3, odds: { 1: 75, 2: 25, 3: 0, 4: 0, 5: 0 } },
			{ level: 4, odds: { 1: 55, 2: 30, 3: 15, 4: 0, 5: 0 } },
			{ level: 5, odds: { 1: 45, 2: 33, 3: 20, 4: 2, 5: 0 } },
			{ level: 6, odds: { 1: 30, 2: 40, 3: 25, 4: 5, 5: 0 } },
			{ level: 7, odds: { 1: 16, 2: 30, 3: 43, 4: 10, 5: 1 } },
			{ level: 8, odds: { 1: 15, 2: 20, 3: 32, 4: 30, 5: 3 } },
			{ level: 9, odds: { 1: 10, 2: 17, 3: 25, 4: 33, 5: 15 } },
			{ level: 10, odds: { 1: 5, 2: 10, 3: 20, 4: 40, 5: 25 } },
			{ level: 11, odds: { 1: 1, 2: 2, 3: 12, 4: 50, 5: 35 } }
		]
	},
	pool: {
		id: 'pool',
		source: [riot191, lbb, academy, flow],
		note: 'Riot confirms 9 copies for Legendary (5-cost and above). Unit counts and the other copy counts come from the three community tables, which agree. Cost 7 is 4 units, all unlockable.',
		rows: [
			{ cost: 1, copiesPerUnit: 30, baseUnits: 14, unlockableUnits: 1 },
			{ cost: 2, copiesPerUnit: 25, baseUnits: 13, unlockableUnits: 5 },
			{ cost: 3, copiesPerUnit: 18, baseUnits: 14, unlockableUnits: 2 },
			{ cost: 4, copiesPerUnit: 10, baseUnits: 13, unlockableUnits: 9 },
			{ cost: 5, copiesPerUnit: 9, baseUnits: 8, unlockableUnits: 11 },
			{ cost: 7, copiesPerUnit: 9, baseUnits: 0, unlockableUnits: 4 }
		]
	},
	xp: {
		id: 'xp',
		source: [riot191, lolWikiXp, lbb, academy, flow],
		note: 'Level 7 to 8 is 60 XP (Riot, patch 19.1, up from 56). Buy XP and passive XP per round come from the LoL Wiki page only.',
		maxLevel: 10,
		xpToNext: [
			{ level: 1, xp: 2 },
			{ level: 2, xp: 2 },
			{ level: 3, xp: 6 },
			{ level: 4, xp: 10 },
			{ level: 5, xp: 20 },
			{ level: 6, xp: 36 },
			{ level: 7, xp: 60 },
			{ level: 8, xp: 68 },
			{ level: 9, xp: 68 }
		],
		buyXp: { gold: 4, xp: 4 },
		passiveXpPerRound: 2
	},
	gold: {
		id: 'gold',
		source: [lolWikiGold],
		note: 'Single source, and the wiki page names no set or patch. Its history also mentions an older streak schedule (2-3 wins 1g, 4 wins 2g, 5+ wins 3g); the tiers here are the ones the page lists in its income section. Interest is counted before passive income.',
		baseIncome: 5,
		earlyIncome: [
			{ round: '1-2', gold: 2 },
			{ round: '1-3', gold: 2 },
			{ round: '1-4', gold: 3 },
			{ round: '2-1', gold: 4 }
		],
		winBonus: 1,
		interest: { goldPerStep: 1, step: 10, cap: 5 },
		streak: [
			{ minStreak: 3, gold: 1 },
			{ minStreak: 5, gold: 2 },
			{ minStreak: 6, gold: 3 }
		]
	},
	augments: {
		id: 'augments',
		source: [lbb, academy],
		note: 'Offer rounds 2-1, 3-2 and 4-2 are stated on community pages and on Set 19 augment entries (K/DA Prismatic Tour at 2-1, Prismatic Ticket at 2-1 and 3-2, True Damage Prismatic Tour at 4-2); no Riot page was found. Tier patterns: each game rolls one pattern for all three picks, chance is the percent of games. Encounters can change the tiers (for example Prismatic Tour makes every augment Prismatic).',
		rounds: ['2-1', '3-2', '4-2'],
		tierPatterns: [
			{ picks: ['Silver', 'Silver', 'Gold'], chance: 4.59 },
			{ picks: ['Silver', 'Silver', 'Prismatic'], chance: 4.59 },
			{ picks: ['Silver', 'Gold', 'Gold'], chance: 11.01 },
			{ picks: ['Silver', 'Gold', 'Prismatic'], chance: 4.59 },
			{ picks: ['Silver', 'Prismatic', 'Prismatic'], chance: 0.92 },
			{ picks: ['Gold', 'Silver', 'Gold'], chance: 16.51 },
			{ picks: ['Gold', 'Silver', 'Prismatic'], chance: 1.83 },
			{ picks: ['Gold', 'Gold', 'Gold'], chance: 20.18 },
			{ picks: ['Gold', 'Gold', 'Prismatic'], chance: 11.01 },
			{ picks: ['Gold', 'Prismatic', 'Silver'], chance: 5.5 },
			{ picks: ['Gold', 'Prismatic', 'Gold'], chance: 9.17 },
			{ picks: ['Gold', 'Prismatic', 'Prismatic'], chance: 0.92 },
			{ picks: ['Prismatic', 'Silver', 'Gold'], chance: 3.67 },
			{ picks: ['Prismatic', 'Silver', 'Prismatic'], chance: 0.92 },
			{ picks: ['Prismatic', 'Gold', 'Gold'], chance: 1.83 },
			{ picks: ['Prismatic', 'Gold', 'Prismatic'], chance: 0.92 },
			{ picks: ['Prismatic', 'Prismatic', 'Gold'], chance: 0.92 },
			{ picks: ['Prismatic', 'Prismatic', 'Prismatic'], chance: 0.92 }
		]
	},
	unlockables: {
		id: 'unlockables',
		source: [riot191],
		note: 'Set mechanic: some units must be unlocked before they appear in the shop (the rightmost shop slot on the next roll). Unlocked units use the normal pool copies for their cost.',
		minAppearancePercent: 20,
		normalWeightAtPlayers: 4,
		legendaryCopies: 9
	}
};
