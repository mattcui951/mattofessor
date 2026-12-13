export type TableSource = {
	url: string;
	title: string;
	/** YYYY-MM-DD, the day the numbers were checked against the source */
	checked: string;
	patch?: string;
};

type Base = { source: TableSource[]; note?: string };

/** Chance (percent) of each unit cost appearing in a shop slot at one player level. */
export type ShopOddsRow = { level: number; odds: Record<string, number> };
export type ShopOddsTable = Base & { id: 'shopOdds'; costs: number[]; rows: ShopOddsRow[] };

export type PoolRow = {
	cost: number;
	copiesPerUnit: number;
	/** Units of this cost that are in the shop pool from the start */
	baseUnits: number;
	/** Units of this cost that need to be unlocked first */
	unlockableUnits: number;
};
export type PoolTable = Base & { id: 'pool'; rows: PoolRow[] };

export type XpTable = Base & {
	id: 'xp';
	/** XP needed to go from `level` to level + 1. The last level has no entry. */
	xpToNext: { level: number; xp: number }[];
	maxLevel: number;
	buyXp: { gold: number; xp: number };
	passiveXpPerRound: number;
};

export type GoldTable = Base & {
	id: 'gold';
	baseIncome: number;
	/** Early rounds that pay less than baseIncome */
	earlyIncome: { round: string; gold: number }[];
	winBonus: number;
	interest: { goldPerStep: number; step: number; cap: number };
	/** Gold per round once a win or loss streak reaches `minStreak` */
	streak: { minStreak: number; gold: number }[];
};

export type AugmentsTable = Base & {
	id: 'augments';
	rounds: string[];
	/** One entry per tier pattern across the three picks. chance is the percent of games. */
	tierPatterns: { picks: [string, string, string]; chance: number }[];
};

export type UnlockablesTable = Base & {
	id: 'unlockables';
	/** An unlocked unit you do not hold shows at least this percent of its normal rate. */
	minAppearancePercent: number;
	/** Players needed to have a 4/5-cost unlockable unit unlocked for its weight to be normal again. */
	normalWeightAtPlayers: number;
	legendaryCopies: number;
};

export type TftTable =
	| ShopOddsTable
	| PoolTable
	| XpTable
	| GoldTable
	| AugmentsTable
	| UnlockablesTable;

export type TftSetTables = {
	set: number;
	name: string;
	patch: string;
	shopOdds?: ShopOddsTable;
	pool?: PoolTable;
	xp?: XpTable;
	gold?: GoldTable;
	augments?: AugmentsTable;
	unlockables?: UnlockablesTable;
};
